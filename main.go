package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"embed"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata"
)

//go:embed vote.html display.html admin.html codes.html
var web embed.FS

//go:embed candidates.csv
var sampleCandidates []byte

func main() {
	if err := run(); err != nil {
		fmt.Println("\n啟動失敗：", err)
		if runtime.GOOS == "windows" {
			fmt.Println("\n請按 Enter 結束…")
			fmt.Scanln()
		}
		os.Exit(1)
	}
}

func run() error {
	dir := os.Getenv("VOTE_DIR")
	if dir == "" {
		exe, err := os.Executable()
		if err != nil {
			return err
		}
		dir = filepath.Dir(exe)
	}
	s, err := openStore(dir, filepath.Join(dir, "data"))
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", ":"+strconv.Itoa(s.cfg.Port))
	if err != nil {
		return fmt.Errorf("連接埠 %d 無法使用，可能程式已經開啟，或請修改 config.json 的 port（%v）", s.cfg.Port, err)
	}
	local := fmt.Sprintf("http://localhost:%d/admin", s.cfg.Port)
	fmt.Printf("\n  %s　%s\n  ----------------------------------------\n", s.cfg.Org, s.cfg.Title)
	if s.cloud {
		fmt.Printf("  雲端版已啟動，投票網址：%s\n  候選人 %d 位，已收選票 %d 張\n", s.voteURL(), len(s.st.Candidates), len(s.st.Ballots))
		return s.serve(ln)
	}
	fmt.Printf("  管理頁　：%s\n  管理密碼：%s\n  投票網址：%s\n", local, s.cfg.AdminPassword, s.voteURL())
	fmt.Printf("  候選人　：%d 位，已收選票 %d 張\n\n  投票期間請勿關閉此視窗，並請關閉電腦的自動睡眠。\n\n", len(s.st.Candidates), len(s.st.Ballots))
	if os.Getenv("VOTE_NO_BROWSER") == "" {
		openBrowser(local)
	}
	return s.serve(ln)
}

func (s *Store) serve(ln net.Listener) error {
	srv := &http.Server{Handler: s.routes(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 90 * time.Second}
	// 主機要求停止時，先讓進行中的投票完成寫入
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	done := make(chan struct{})
	go func() {
		<-stop
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(ctx)
		close(done)
	}()
	if err := srv.Serve(ln); err != http.ErrServerClosed {
		return err
	}
	<-done
	return nil
}

func openBrowser(u string) {
	switch runtime.GOOS {
	case "windows":
		exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start()
	case "darwin":
		exec.Command("open", u).Start()
	}
}

func lanIPs() []string {
	var out []string
	// 對外路由所用的位址優先（不會真的送出封包）
	if c, err := net.Dial("udp4", "192.0.2.1:9"); err == nil {
		out = append(out, c.LocalAddr().(*net.UDPAddr).IP.String())
		c.Close()
	}
	as, _ := net.InterfaceAddrs()
	for _, a := range as {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
			if ip := n.IP.String(); len(out) == 0 || out[0] != ip {
				out = append(out, ip)
			}
		}
	}
	if len(out) == 0 {
		out = []string{"localhost"}
	}
	return out
}

func (s *Store) voteURL() string {
	if s.cfg.PublicURL != "" {
		return s.cfg.PublicURL + "/"
	}
	if s.autoURL != "" {
		return s.autoURL + "/"
	}
	return fmt.Sprintf("http://%s:%d/", lanIPs()[0], s.cfg.Port)
}

// ---- HTTP ----

func reply(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, err error) {
	var a *apiError
	if errors.As(err, &a) {
		reply(w, a.Status, map[string]any{"error": a.Msg, "code": a.Code})
		return
	}
	reply(w, 400, map[string]any{"error": err.Error()})
}

func body(w http.ResponseWriter, r *http.Request, v any) bool {
	if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
		reply(w, 415, map[string]any{"error": "格式錯誤"})
		return false
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(v); err != nil {
		reply(w, 400, map[string]any{"error": "資料格式錯誤"})
		return false
	}
	return true
}

func page(name string) http.HandlerFunc {
	b, err := web.ReadFile(name)
	if err != nil {
		panic(err)
	}
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(b)
	}
}

func (s *Store) adminToken() string   { return sign(s.key, "admin:"+s.cfg.AdminPassword) }
func (s *Store) displayToken() string { return sign(s.key, "display")[:24] }

func (s *Store) isAdmin(r *http.Request) bool {
	c, err := r.Cookie("ev_admin")
	return err == nil && hmac.Equal([]byte(c.Value), []byte(s.adminToken()))
}

func (s *Store) admin(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.isAdmin(r) {
			reply(w, 401, map[string]any{"error": "請先登入"})
			return
		}
		h(w, r)
	}
}

// 錯誤嘗試逐一排隊並延遲回應：同時大量猜測也不會變快，輸入正確的人不受影響
var loginGate, codeGate = make(chan struct{}, 1), make(chan struct{}, 4)

func penalty(gate chan struct{}, d time.Duration) {
	gate <- struct{}{}
	time.Sleep(d)
	<-gate
}

func (s *Store) setCookie(w http.ResponseWriter, name, val string, days int, ss http.SameSite) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: val, Path: "/", MaxAge: days * 86400, HttpOnly: true, Secure: s.cloud && os.Getenv("VOTE_INSECURE") == "", SameSite: ss})
}

func (s *Store) routes() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /{$}", page("vote.html"))
	m.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "ok") })
	m.HandleFunc("GET /display", page("display.html"))
	m.HandleFunc("GET /admin", page("admin.html"))
	m.HandleFunc("GET /admin/codes", page("codes.html"))
	m.HandleFunc("POST /api/session", s.hSession)
	m.HandleFunc("POST /api/vote", s.hVote)
	m.HandleFunc("GET /api/results", s.hResults)
	m.HandleFunc("GET /qr.png", s.hQR)
	m.HandleFunc("POST /api/admin/login", s.hLogin)
	m.HandleFunc("GET /api/admin/info", s.admin(s.hInfo))
	m.HandleFunc("POST /api/admin/config", s.admin(s.hConfig))
	m.HandleFunc("POST /api/admin/tunnel", s.admin(s.hTunnel))
	m.HandleFunc("POST /api/admin/candidates", s.admin(s.hCandidates))
	m.HandleFunc("POST /api/admin/phase", s.admin(s.hPhase))
	m.HandleFunc("POST /api/admin/reset", s.admin(s.hReset))
	m.HandleFunc("POST /api/admin/codes", s.admin(s.hNewCodes))
	m.HandleFunc("GET /api/admin/codes", s.admin(s.hCodes))
	m.HandleFunc("GET /api/admin/results.csv", s.admin(s.hResultsCSV))
	m.HandleFunc("GET /api/admin/ballots.csv", s.admin(s.hBallotsCSV))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		m.ServeHTTP(w, r)
	})
}

func withCookie(r *http.Request, ts []string) []string {
	if len(ts) > 8 {
		ts = ts[:8]
	}
	if c, err := r.Cookie("ev_dev"); err == nil {
		ts = append(ts, c.Value)
	}
	return ts
}

func (s *Store) hSession(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Tokens []string `json:"tokens"`
		FP     string   `json:"fp"`
	}
	if !body(w, r, &q) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if !strings.HasPrefix(r.Host, "localhost") {
		s.reached = true
	}
	out := map[string]any{"org": s.cfg.Org, "title": s.cfg.Title, "date": s.cfg.Date, "phase": s.st.Phase, "mode": s.cfg.Mode,
		"max": s.cfg.VotesPerBallot, "seats": s.cfg.Seats, "candidates": s.st.Candidates, "voted": false, "needCode": s.cfg.Mode == "code"}
	if s.cfg.Mode == "device" {
		ids := s.validTokens(withCookie(r, q.Tokens))
		var tok string
		for _, id := range ids {
			tok = id + "." + sign(s.st.Secret, "dev:"+id)[:32]
			if _, ok := s.st.Devices[id]; ok {
				out["voted"] = true
				break
			}
		}
		if tok == "" {
			tok = s.newToken()
		}
		if s.st.Prints[sign(s.st.Secret, "fp:"+q.FP)] {
			out["needCode"] = true
		}
		out["token"] = tok
		s.setCookie(w, "ev_dev", tok, 180, http.SameSiteLaxMode)
	}
	reply(w, 200, out)
}

func (s *Store) hVote(w http.ResponseWriter, r *http.Request) {
	var q voteReq
	if !body(w, r, &q) {
		return
	}
	q.Tokens = withCookie(r, q.Tokens)
	if err := s.vote(q); err != nil {
		var a *apiError
		if errors.As(err, &a) && a.Code == "badcode" {
			penalty(codeGate, 400*time.Millisecond)
		}
		fail(w, err)
		return
	}
	reply(w, 200, map[string]any{"ok": true})
}

func (s *Store) hResults(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.isAdmin(r) && !hmac.Equal([]byte(r.URL.Query().Get("key")), []byte(s.displayToken())) {
		reply(w, 401, map[string]any{"error": "請由管理頁開啟開票畫面"})
		return
	}
	rows, draw := tally(s.st.Candidates, s.st.Ballots, s.cfg.Seats)
	hidden := s.cfg.HideUntilClose && s.st.Phase != "closed"
	if hidden {
		rows, draw = tally(s.st.Candidates, nil, s.cfg.Seats)
	}
	reply(w, 200, map[string]any{"org": s.cfg.Org, "title": s.cfg.Title, "date": s.cfg.Date, "phase": s.st.Phase, "seats": s.cfg.Seats, "max": s.cfg.VotesPerBallot,
		"ballots": len(s.st.Ballots), "hidden": hidden, "draw": draw, "rows": rows})
}

func (s *Store) hQR(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	u := s.voteURL()
	s.mu.Unlock()
	b, err := qrPNG(u, 1200)
	if err != nil {
		fail(w, err)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	if r.URL.Query().Get("dl") != "" {
		w.Header().Set("Content-Disposition", `attachment; filename="vote-qrcode.png"`)
	}
	w.Write(b)
}

func (s *Store) hLogin(w http.ResponseWriter, r *http.Request) {
	var q struct{ Password string }
	if !body(w, r, &q) {
		return
	}
	s.mu.Lock()
	ok := hmac.Equal([]byte(sign(s.key, q.Password)), []byte(sign(s.key, s.cfg.AdminPassword)))
	tok := s.adminToken()
	s.mu.Unlock()
	if !ok {
		penalty(loginGate, 700*time.Millisecond)
		reply(w, 401, map[string]any{"error": "密碼不正確"})
		return
	}
	s.setCookie(w, "ev_admin", tok, 7, http.SameSiteStrictMode)
	reply(w, 200, map[string]any{"ok": true})
}

func (s *Store) hInfo(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	used := 0
	for _, u := range s.st.Codes {
		if u != "" {
			used++
		}
	}
	c := s.cfg
	c.AdminPassword = ""
	reply(w, 200, map[string]any{"config": c, "phase": s.st.Phase, "ballots": len(s.st.Ballots), "candidates": s.st.Candidates,
		"codes": len(s.st.Codes), "codesUsed": used, "voteUrl": s.voteURL(), "displayPath": "/display?key=" + s.displayToken(), "reached": s.reached, "cloud": s.cloud, "log": s.st.Log})
}

func (s *Store) hConfig(w http.ResponseWriter, r *http.Request) {
	var q Config
	if !body(w, r, &q) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	n := s.cfg
	n.Org, n.Title, n.Date = strings.TrimSpace(q.Org), strings.TrimSpace(q.Title), strings.TrimSpace(q.Date)
	n.PublicURL = strings.TrimRight(strings.TrimSpace(q.PublicURL), "/")
	n.HideUntilClose = q.HideUntilClose
	if q.VotesPerBallot != n.VotesPerBallot || q.Seats != n.Seats || q.Mode != n.Mode {
		if s.st.Phase != "ready" {
			fail(w, errors.New("投票開始後不能更改可投人數、應選名額與防重複方式"))
			return
		}
		n.VotesPerBallot, n.Seats, n.Mode = q.VotesPerBallot, q.Seats, q.Mode
	}
	if err := n.validate(); err != nil {
		fail(w, err)
		return
	}
	old := s.cfg
	s.cfg = n
	if err := s.saveConfig(); err != nil {
		s.cfg = old
		fail(w, fmt.Errorf("無法寫入 config.json：%v", err))
		return
	}
	reply(w, 200, map[string]any{"ok": true})
}

func (s *Store) hCandidates(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Text   string `json:"text"`
		Reload bool   `json:"reload"`
	}
	if !body(w, r, &q) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.st.Phase != "ready" {
		fail(w, errors.New("投票開始後不能更換名單"))
		return
	}
	var c []Candidate
	var err error
	if q.Reload {
		c, err = s.readCandidateFile()
	} else {
		c, err = parseCandidates([]byte(q.Text))
	}
	if err != nil {
		fail(w, err)
		return
	}
	if !q.Reload {
		var buf bytes.Buffer
		buf.WriteString("\xef\xbb\xbf")
		cw := csv.NewWriter(&buf)
		cw.UseCRLF = true
		cw.Write([]string{"編號", "姓名", "備註"})
		for _, x := range c {
			cw.Write([]string{x.ID, x.Name, x.Note})
		}
		cw.Flush()
		if err = writeAtomic(filepath.Join(s.dir, "candidates.csv"), buf.Bytes()); err != nil {
			fail(w, err)
			return
		}
	}
	s.st.Candidates = c
	s.log("載入候選人名單，共 %d 位", len(c))
	s.finish(w)
}

func (s *Store) finish(w http.ResponseWriter) {
	if err := s.save(); err != nil {
		reply(w, 500, map[string]any{"error": "存檔失敗：" + err.Error()})
		return
	}
	reply(w, 200, map[string]any{"ok": true})
}

func (s *Store) hPhase(w http.ResponseWriter, r *http.Request) {
	var q struct{ To string }
	if !body(w, r, &q) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case q.To == "open" && s.st.Phase == "ready":
		if s.cfg.VotesPerBallot > len(s.st.Candidates) || s.cfg.Seats > len(s.st.Candidates) {
			fail(w, errors.New("候選人數少於可投人數或應選名額，請先檢查設定"))
			return
		}
		if s.cfg.Mode == "code" && len(s.st.Codes) == 0 {
			fail(w, errors.New("序號模式需先產生投票序號"))
			return
		}
		s.log("開始投票（候選人 %d 位、每票最多 %d 人、應選 %d 人）", len(s.st.Candidates), s.cfg.VotesPerBallot, s.cfg.Seats)
	case q.To == "open" && s.st.Phase == "closed":
		s.log("重新開放投票（當時已收 %d 張）", len(s.st.Ballots))
	case q.To == "closed" && s.st.Phase == "open":
		s.log("截止投票，共收 %d 張選票", len(s.st.Ballots))
	default:
		fail(w, errors.New("狀態已變更，請重新整理"))
		return
	}
	s.st.Phase = q.To
	s.finish(w)
}

func (s *Store) hReset(w http.ResponseWriter, r *http.Request) {
	var q struct {
		Confirm   string `json:"confirm"`
		DropCodes bool   `json:"dropCodes"`
	}
	if !body(w, r, &q) {
		return
	}
	if q.Confirm != "清除" {
		fail(w, errors.New("請輸入「清除」以確認"))
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	b, err := json.Marshal(&s.st)
	if err == nil {
		err = writeAtomic(filepath.Join(s.data, "backup-"+time.Now().Format("20060102-150405")+".json"), b)
	}
	if err != nil {
		fail(w, fmt.Errorf("備份失敗，未清除：%v", err))
		return
	}
	codes := map[string]string{}
	if !q.DropCodes {
		for c := range s.st.Codes {
			codes[c] = ""
		}
	}
	n := len(s.st.Ballots)
	s.st = State{Phase: "ready", Secret: randHex(32), Candidates: s.st.Candidates, Devices: map[string]string{}, Prints: map[string]bool{}, Codes: codes, Log: s.st.Log}
	s.log("清除所有選票並重新準備（清除前 %d 張，已備份）", n)
	s.finish(w)
}

func (s *Store) hNewCodes(w http.ResponseWriter, r *http.Request) {
	var q struct{ Count int }
	if !body(w, r, &q) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if q.Count < 1 || q.Count+len(s.st.Codes) > 5000 {
		fail(w, errors.New("序號總數需介於 1 到 5000"))
		return
	}
	for i := 0; i < q.Count; {
		c := randCode(6)
		if _, dup := s.st.Codes[c]; !dup {
			s.st.Codes[c] = ""
			i++
		}
	}
	s.log("新增 %d 組投票序號，累計 %d 組", q.Count, len(s.st.Codes))
	s.finish(w)
}

// 只列出未使用的序號，避免重印到已用過的票
func (s *Store) hCodes(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := []string{}
	for c, u := range s.st.Codes {
		if u == "" {
			list = append(list, c)
		}
	}
	sort.Strings(list)
	reply(w, 200, map[string]any{"codes": list, "org": s.cfg.Org, "title": s.cfg.Title, "url": s.voteURL()})
}

func sendCSV(w http.ResponseWriter, name string, rows [][]string) {
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	io.WriteString(w, "\xef\xbb\xbf")
	c := csv.NewWriter(w)
	c.UseCRLF = true
	c.WriteAll(rows)
}

func (s *Store) hResultsCSV(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.st.Phase != "closed" {
		fail(w, errors.New("截止投票後才能匯出"))
		return
	}
	rows, draw := tally(s.st.Candidates, s.st.Ballots, s.cfg.Seats)
	out := [][]string{{s.cfg.Org, s.cfg.Title, s.cfg.Date}, {"選票數", strconv.Itoa(len(s.st.Ballots)), "應選", strconv.Itoa(s.cfg.Seats)}, {"名次", "編號", "姓名", "備註", "得票數", "結果"}}
	label := map[string]string{"win": "當選", "tie": fmt.Sprintf("同票待抽籤（抽出 %d 席）", draw), "lose": ""}
	for _, x := range rows {
		out = append(out, []string{strconv.Itoa(x.Rank), x.ID, x.Name, x.Note, strconv.Itoa(x.Votes), label[x.Status]})
	}
	sendCSV(w, "results.csv", out)
}

func (s *Store) hBallotsCSV(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.st.Phase != "closed" {
		fail(w, errors.New("截止投票後才能匯出"))
		return
	}
	names := map[string]string{}
	for _, c := range s.st.Candidates {
		names[c.ID] = c.ID + " " + c.Name
	}
	out := [][]string{{"選票（順序已隨機打散）"}}
	for i, b := range s.st.Ballots {
		row := []string{strconv.Itoa(i + 1)}
		for _, p := range b {
			row = append(row, names[p])
		}
		out = append(out, row)
	}
	sendCSV(w, "ballots.csv", out)
}
