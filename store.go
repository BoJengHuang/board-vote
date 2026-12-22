package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type Config struct {
	Org            string `json:"org"`            // 小標題，例如選舉名稱
	Title          string `json:"title"`          // 大標題，例如活動主題
	Date           string `json:"date"`           // 選舉日期
	VotesPerBallot int    `json:"votesPerBallot"` // 每張選票最多可投人數
	Seats          int    `json:"seats"`          // 應選名額
	Mode           string `json:"mode"`           // device / code
	HideUntilClose bool   `json:"hideUntilClose"` // 投票期間隱藏票數
	PublicURL      string `json:"publicUrl"`      // 固定對外網址
	Port           int    `json:"port"`
	AdminPassword  string `json:"adminPassword"`
}

type Candidate struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Note string `json:"note,omitempty"`
}

type LogEntry struct {
	At   string `json:"at"`
	Text string `json:"text"`
}

// State 刻意把「選票內容」與「誰投過了」分開存放，兩者之間沒有任何關聯欄位，
// 也不記錄每張票的時間與 IP；選票以隨機位置插入，因此無法由順序回推投票者。
type State struct {
	Phase      string            `json:"phase"` // ready / open / closed
	Secret     string            `json:"secret"`
	Candidates []Candidate       `json:"candidates"`
	Ballots    [][]string        `json:"ballots"`
	Devices    map[string]string `json:"devices"`      // 已投票裝置 -> 該次送出的重試識別碼
	Prints     map[string]bool   `json:"fingerprints"` // 已投票裝置特徵碼（加鹽雜湊）
	Codes      map[string]string `json:"codes"`        // 投票序號 -> 空字串代表未使用
	Log        []LogEntry        `json:"log"`
}

type Store struct {
	mu      sync.Mutex
	dir     string // 執行檔所在資料夾
	data    string
	cfg     Config
	st      State
	cloud   bool   // 雲端部署
	autoURL string // 雲端主機自動提供的固定網址
	reached bool   // 是否有手機成功開啟過投票頁（只供連線檢查，不記錄時間與來源）
	key     string // 安裝金鑰（管理登入與開票連結用）
}

func randHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func randInt(n int) int {
	v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
	if err != nil {
		panic(err)
	}
	return int(v.Int64())
}

// 去除容易看錯的 0 O 1 I L
const codeAlphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"

func randCode(n int) string {
	b := make([]byte, n)
	for i := range b {
		b[i] = codeAlphabet[randInt(len(codeAlphabet))]
	}
	return string(b)
}

func sign(key, msg string) string {
	h := hmac.New(sha256.New, []byte(key))
	h.Write([]byte(msg))
	return hex.EncodeToString(h.Sum(nil))
}

func writeAtomic(path string, b []byte) error {
	tmp := path + ".tmp"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	// Windows 防毒軟體可能短暫鎖住檔案，重試數次
	for i := 0; i < 10; i++ {
		if err = os.Rename(tmp, path); err == nil {
			return nil
		}
		time.Sleep(20 * time.Millisecond)
	}
	return err
}

func (s *Store) saveConfig() error {
	c := s.cfg
	if s.cloud { // 雲端版的密碼與連接埠由主機環境變數提供，不寫進檔案
		c.AdminPassword, c.Port = "", 0
	}
	b, _ := json.MarshalIndent(c, "", "  ")
	return writeAtomic(filepath.Join(s.dir, "config.json"), append(b, '\n'))
}

func (s *Store) save() error {
	b, err := json.Marshal(&s.st)
	if err != nil {
		return err
	}
	return writeAtomic(filepath.Join(s.data, "election.json"), b)
}

func (s *Store) log(format string, a ...any) {
	s.st.Log = append(s.st.Log, LogEntry{time.Now().Format("2006-01-02 15:04:05"), fmt.Sprintf(format, a...)})
}

func (c *Config) validate() error {
	if c.VotesPerBallot < 1 || c.Seats < 1 {
		return errors.New("每票可投人數與應選名額都必須至少為 1")
	}
	if c.Mode != "device" && c.Mode != "code" {
		return errors.New("mode 只能是 device 或 code")
	}
	if c.PublicURL != "" && !strings.HasPrefix(c.PublicURL, "http://") && !strings.HasPrefix(c.PublicURL, "https://") {
		return errors.New("固定網址必須以 http:// 或 https:// 開頭")
	}
	if len(c.PublicURL) > 200 {
		return errors.New("固定網址過長")
	}
	return nil
}

func openStore(dir, data string) (*Store, error) {
	s := &Store{dir: dir, data: data}
	s.cfg = Config{Org: "理事選舉", Title: "中原扶青家庭日暨社員大會", VotesPerBallot: 5, Seats: 17, Mode: "device", Port: 8080}
	s.cloud = os.Getenv("VOTE_CLOUD") != "" || os.Getenv("RENDER") != ""
	if s.cloud {
		// 雲端網址任何人都能開啟，因此預設使用一人一組序號
		s.cfg.Mode = "code"
		s.autoURL = strings.TrimRight(os.Getenv("RENDER_EXTERNAL_URL"), "/")
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return nil, fmt.Errorf("無法使用硬碟 %s，請確認已掛載 Disk：%v", dir, err)
		}
		p := filepath.Join(dir, "candidates.csv")
		if _, err := os.Stat(p); os.IsNotExist(err) {
			if err = writeAtomic(p, sampleCandidates); err != nil {
				return nil, fmt.Errorf("無法寫入硬碟 %s：%v", dir, err)
			}
		}
	}
	b, err := os.ReadFile(filepath.Join(dir, "config.json"))
	if err == nil {
		if err = json.Unmarshal(bytes.TrimPrefix(b, []byte("\xef\xbb\xbf")), &s.cfg); err != nil {
			return nil, fmt.Errorf("config.json 格式有誤：%v", err)
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	s.cfg.PublicURL = strings.TrimRight(strings.TrimSpace(s.cfg.PublicURL), "/")
	if s.cfg.Port == 0 {
		s.cfg.Port = 8080
	}
	if err = s.cfg.validate(); err != nil {
		return nil, fmt.Errorf("config.json：%v", err)
	}
	if s.cloud {
		s.cfg.AdminPassword = strings.TrimSpace(os.Getenv("ADMIN_PASSWORD"))
		if len(s.cfg.AdminPassword) < 10 {
			return nil, errors.New("請在主機的環境變數 ADMIN_PASSWORD 設定至少 10 個字元的管理密碼")
		}
		if p, err := strconv.Atoi(os.Getenv("PORT")); err == nil {
			s.cfg.Port = p
		}
	} else if s.cfg.AdminPassword == "" {
		s.cfg.AdminPassword = strings.ToLower(randCode(10))
		if err = s.saveConfig(); err != nil {
			return nil, fmt.Errorf("無法寫入 config.json（請先解壓縮，並放在可寫入的資料夾）：%v", err)
		}
	}
	if err = os.MkdirAll(data, 0o700); err != nil {
		return nil, err
	}
	kp := filepath.Join(data, "install.key")
	kb, err := os.ReadFile(kp)
	if err != nil || len(kb) < 32 {
		kb = []byte(randHex(32))
		if err = writeAtomic(kp, kb); err != nil {
			return nil, err
		}
	}
	s.key = string(kb)

	b, err = os.ReadFile(filepath.Join(data, "election.json"))
	switch {
	case err == nil:
		if err = json.Unmarshal(b, &s.st); err != nil {
			return nil, fmt.Errorf("投票資料檔 data/election.json 損毀，為避免覆蓋票數已停止啟動：%v", err)
		}
	case os.IsNotExist(err):
		s.st = State{Phase: "ready", Secret: randHex(32)}
	default:
		return nil, err
	}
	if s.st.Devices == nil {
		s.st.Devices = map[string]string{}
	}
	if s.st.Prints == nil {
		s.st.Prints = map[string]bool{}
	}
	if s.st.Codes == nil {
		s.st.Codes = map[string]string{}
	}
	if s.st.Phase == "ready" {
		c, err := s.readCandidateFile()
		if err != nil {
			return nil, err
		}
		s.st.Candidates = c
	}
	return s, s.save()
}

func (s *Store) readCandidateFile() ([]Candidate, error) {
	for _, n := range []string{"candidates.csv", "candidates.json"} {
		b, err := os.ReadFile(filepath.Join(s.dir, n))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		c, err := parseCandidates(b)
		if err != nil {
			return nil, fmt.Errorf("%s：%v", n, err)
		}
		return c, nil
	}
	return nil, errors.New("找不到 candidates.csv 或 candidates.json")
}

func parseCandidates(b []byte) ([]Candidate, error) {
	b = bytes.TrimSpace(bytes.TrimPrefix(b, []byte("\xef\xbb\xbf")))
	if !utf8.Valid(b) {
		return nil, errors.New("檔案不是 UTF-8 編碼。請在 Excel 另存為「CSV UTF-8」，或改由管理頁上傳（會自動轉換 Big5）")
	}
	var out []Candidate
	if len(b) > 0 && b[0] == '[' {
		var raw []struct {
			ID   any    `json:"id"`
			Name string `json:"name"`
			Note string `json:"note"`
		}
		if err := json.Unmarshal(b, &raw); err != nil {
			return nil, fmt.Errorf("JSON 格式有誤：%v", err)
		}
		for _, r := range raw {
			id := ""
			if r.ID != nil {
				id = fmt.Sprint(r.ID)
			}
			out = append(out, Candidate{id, r.Name, r.Note})
		}
	} else {
		r := csv.NewReader(bytes.NewReader(b))
		r.FieldsPerRecord = -1
		r.TrimLeadingSpace = true
		rows, err := r.ReadAll()
		if err != nil {
			return nil, fmt.Errorf("CSV 格式有誤：%v", err)
		}
		for i, row := range rows {
			if strings.TrimSpace(strings.Join(row, "")) == "" {
				continue
			}
			if len(row) < 2 {
				return nil, fmt.Errorf("第 %d 列至少要有「編號,姓名」兩欄", i+1)
			}
			if h := strings.TrimSpace(row[1]); i == 0 && (h == "姓名" || strings.EqualFold(h, "name")) {
				continue
			}
			c := Candidate{ID: row[0], Name: row[1]}
			if len(row) > 2 {
				c.Note = row[2]
			}
			out = append(out, c)
		}
	}
	seen := map[string]bool{}
	for i := range out {
		c := &out[i]
		c.ID, c.Name, c.Note = strings.TrimSpace(c.ID), strings.TrimSpace(c.Name), strings.TrimSpace(c.Note)
		if c.ID == "" || c.Name == "" {
			return nil, fmt.Errorf("第 %d 位候選人缺少編號或姓名", i+1)
		}
		if seen[c.ID] {
			return nil, fmt.Errorf("編號 %s 重複", c.ID)
		}
		seen[c.ID] = true
	}
	if len(out) == 0 {
		return nil, errors.New("名單是空的")
	}
	return out, nil
}

// ---- 裝置識別碼 ----

func (s *Store) newToken() string {
	id := randHex(16)
	return id + "." + sign(s.st.Secret, "dev:"+id)[:32]
}

func (s *Store) validTokens(ts []string) []string {
	var ids []string
	for _, t := range ts {
		id, mac, ok := strings.Cut(t, ".")
		if ok && hmac.Equal([]byte(mac), []byte(sign(s.st.Secret, "dev:"+id)[:32])) {
			ids = append(ids, id)
		}
	}
	return ids
}

type apiError struct {
	Status int
	Code   string
	Msg    string
}

func (e *apiError) Error() string { return e.Msg }

type voteReq struct {
	Tokens []string `json:"tokens"`
	FP     string   `json:"fp"`
	Code   string   `json:"code"`
	Picks  []string `json:"picks"`
	RID    string   `json:"rid"`
}

func normCode(c string) string {
	return strings.ToUpper(strings.NewReplacer(" ", "", "-", "", "　", "").Replace(c))
}

func (s *Store) vote(q voteReq) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(q.RID) < 8 || len(q.RID) > 64 {
		return &apiError{400, "bad", "資料不完整，請重新整理頁面"}
	}
	device := s.cfg.Mode == "device"
	code := normCode(q.Code)
	ids := s.validTokens(q.Tokens)

	// 送出後斷線再重送：視為同一次投票，不重複計票
	if u := s.st.Codes[code]; code != "" && u == q.RID {
		return nil
	}
	if device {
		for _, id := range ids {
			if u, ok := s.st.Devices[id]; ok {
				if u == q.RID {
					return nil
				}
				return &apiError{409, "voted", "您已完成投票，請勿重複提交"}
			}
		}
	}
	if s.st.Phase != "open" {
		return &apiError{403, "phase", "目前不在投票時間"}
	}

	valid := map[string]bool{}
	for _, c := range s.st.Candidates {
		valid[c.ID] = true
	}
	picks := append([]string(nil), q.Picks...)
	sort.Strings(picks)
	for i, p := range picks {
		if !valid[p] || (i > 0 && picks[i-1] == p) {
			return &apiError{400, "bad", "選票內容有誤，請重新整理頁面"}
		}
	}
	if len(picks) == 0 {
		return &apiError{400, "bad", "請至少選擇 1 人"}
	}
	if len(picks) > s.cfg.VotesPerBallot {
		return &apiError{400, "over", fmt.Sprintf("每張選票最多 %d 人", s.cfg.VotesPerBallot)}
	}

	print, useCode := "", !device
	if device {
		if len(ids) == 0 {
			return &apiError{400, "bad", "無法識別裝置，請重新整理頁面後再試"}
		}
		if len(q.FP) < 8 {
			return &apiError{400, "bad", "無法取得裝置特徵，請重新整理頁面後再試"}
		}
		print = sign(s.st.Secret, "fp:"+q.FP)
		if s.st.Prints[print] {
			useCode = true
			if code == "" {
				return &apiError{409, "needcode", "此裝置特徵已有投票紀錄。若您尚未投票，請向服務台索取投票序號"}
			}
		}
	}
	if useCode {
		u, ok := s.st.Codes[code]
		if !ok {
			return &apiError{403, "badcode", "投票序號不正確，請再確認一次"}
		}
		if u != "" {
			return &apiError{409, "usedcode", "這組投票序號已經使用過"}
		}
	}

	// 寫入；若存檔失敗則完整還原，避免畫面票數與檔案不一致
	pos := randInt(len(s.st.Ballots) + 1)
	old := s.st.Ballots
	nb := make([][]string, 0, len(old)+1)
	nb = append(append(append(nb, old[:pos]...), picks), old[pos:]...)
	s.st.Ballots = nb
	hadPrint := s.st.Prints[print]
	if device {
		for _, id := range ids {
			s.st.Devices[id] = q.RID
		}
		s.st.Prints[print] = true
	}
	if useCode {
		s.st.Codes[code] = q.RID
	}
	if err := s.save(); err != nil {
		s.st.Ballots = old
		if device {
			for _, id := range ids {
				delete(s.st.Devices, id)
			}
			if !hadPrint {
				delete(s.st.Prints, print)
			}
		}
		if useCode {
			s.st.Codes[code] = ""
		}
		fmt.Println("!! 存檔失敗，該票未計入：", err)
		return &apiError{500, "save", "系統存檔失敗，此票尚未計入，請再按一次送出"}
	}
	return nil
}

// ---- 計票 ----

type Row struct {
	Candidate
	Votes  int    `json:"votes"`
	Rank   int    `json:"rank"`
	Status string `json:"status"` // win 當選 / tie 同票待抽籤 / lose
}

// tally 回傳排序後結果，以及同票者需抽出的席次數。得 0 票者不列當選。
func tally(cands []Candidate, ballots [][]string, seats int) ([]Row, int) {
	n := map[string]int{}
	for _, b := range ballots {
		for _, p := range b {
			n[p]++
		}
	}
	rows := make([]Row, len(cands))
	for i, c := range cands {
		rows[i] = Row{Candidate: c, Votes: n[c.ID], Status: "lose"}
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].Votes > rows[j].Votes })
	for i := range rows {
		rows[i].Rank = i + 1
		if i > 0 && rows[i].Votes == rows[i-1].Votes {
			rows[i].Rank = rows[i-1].Rank
		}
	}
	tieAt := -1
	if len(rows) > seats && rows[seats-1].Votes > 0 && rows[seats-1].Votes == rows[seats].Votes {
		tieAt = rows[seats].Votes
	}
	wins := 0
	for i := range rows {
		switch {
		case rows[i].Votes == tieAt:
			rows[i].Status = "tie"
		case i < seats && rows[i].Votes > 0:
			rows[i].Status = "win"
			wins++
		}
	}
	if tieAt < 0 {
		return rows, 0
	}
	return rows, seats - wins
}
