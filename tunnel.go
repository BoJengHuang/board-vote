package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
)

func findTailscale() string {
	if p, err := exec.LookPath("tailscale"); err == nil {
		return p
	}
	for _, p := range []string{"/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", `C:\Program Files\Tailscale\tailscale.exe`} {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	return ""
}

var approveLink = regexp.MustCompile(`https://login\.tailscale\.com/\S+`)

// 以 Tailscale Funnel 取得固定的對外 HTTPS 網址，並寫入設定
func (s *Store) hTunnel(w http.ResponseWriter, r *http.Request) {
	var q struct{}
	if !body(w, r, &q) {
		return
	}
	if s.cloud {
		fail(w, errors.New("雲端版已有固定網址，不需要設定"))
		return
	}
	bin := findTailscale()
	if bin == "" {
		reply(w, 200, map[string]any{"step": "install"})
		return
	}
	run := func(sec int, args ...string) (string, error) {
		ctx, cancel := context.WithTimeout(r.Context(), time.Duration(sec)*time.Second)
		defer cancel()
		c := exec.CommandContext(ctx, bin, args...)
		c.Env = append(os.Environ(), "TAILSCALE_BE_CLI=1") // Mac 版 App 以指令模式執行
		c.WaitDelay = time.Second
		b, err := c.CombinedOutput()
		return string(b), err
	}
	out, err := run(8, "status", "--json")
	var st struct {
		BackendState string
		Self         struct{ DNSName string }
	}
	if i := strings.Index(out, "{"); i >= 0 {
		json.NewDecoder(strings.NewReader(out[i:])).Decode(&st)
	}
	host := strings.TrimSuffix(st.Self.DNSName, ".")
	if st.BackendState != "Running" || host == "" {
		reply(w, 200, map[string]any{"step": "login"})
		return
	}
	s.mu.Lock()
	port := s.cfg.Port
	s.mu.Unlock()
	out, err = run(14, "funnel", "--bg", strconv.Itoa(port))
	if err != nil {
		if l := approveLink.FindString(out); l != "" {
			reply(w, 200, map[string]any{"step": "approve", "link": l})
			return
		}
		out = strings.TrimSpace(out)
		if len(out) > 400 {
			out = strings.ToValidUTF8(out[:400], "")
		}
		fail(w, errors.New("Tailscale 回報："+out))
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	old := s.cfg.PublicURL
	s.cfg.PublicURL = "https://" + host
	if err := s.saveConfig(); err != nil {
		s.cfg.PublicURL = old
		fail(w, err)
		return
	}
	reply(w, 200, map[string]any{"step": "done", "url": s.cfg.PublicURL})
}
