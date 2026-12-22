package main

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/png"
)

// 純標準庫 QR Code 產生器：byte mode、容錯等級 M、版本 1–10（最長 213 bytes）。

var (
	qrTotal  = []int{0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346}
	qrEcc    = []int{0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26}
	qrBlocks = []int{0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5}
	qrAlign  = [][]int{nil, nil, {6, 18}, {6, 22}, {6, 26}, {6, 30}, {6, 34}, {6, 22, 38}, {6, 24, 42}, {6, 26, 46}, {6, 28, 50}}
)

func gfMul(a, b byte) byte {
	z := 0
	for i := 7; i >= 0; i-- {
		z = (z << 1) ^ ((z >> 7) * 0x11D)
		z ^= int((b>>uint(i))&1) * int(a)
	}
	return byte(z)
}

func rsRemainder(data []byte, n int) []byte {
	div := make([]byte, n)
	div[n-1] = 1
	root := byte(1)
	for i := 0; i < n; i++ {
		for j := 0; j < n; j++ {
			div[j] = gfMul(div[j], root)
			if j+1 < n {
				div[j] ^= div[j+1]
			}
		}
		root = gfMul(root, 2)
	}
	res := make([]byte, n)
	for _, b := range data {
		f := b ^ res[0]
		copy(res, res[1:])
		res[n-1] = 0
		for i := range res {
			res[i] ^= gfMul(div[i], f)
		}
	}
	return res
}

func qrEncode(text string) ([][]bool, error) {
	data := []byte(text)
	ver, capBytes := 0, 0
	for v := 1; v <= 10; v++ {
		capBytes = qrTotal[v] - qrEcc[v]*qrBlocks[v]
		cnt := 8
		if v >= 10 {
			cnt = 16
		}
		if 4+cnt+8*len(data) <= capBytes*8 {
			ver = v
			break
		}
	}
	if ver == 0 {
		return nil, errors.New("網址過長，無法產生 QR Code")
	}
	var bits []byte
	put := func(val, n int) {
		for i := n - 1; i >= 0; i-- {
			bits = append(bits, byte(val>>uint(i))&1)
		}
	}
	put(4, 4)
	if ver >= 10 {
		put(len(data), 16)
	} else {
		put(len(data), 8)
	}
	for _, b := range data {
		put(int(b), 8)
	}
	for i := 0; i < 4 && len(bits) < capBytes*8; i++ {
		bits = append(bits, 0)
	}
	for len(bits)%8 != 0 {
		bits = append(bits, 0)
	}
	cw := make([]byte, 0, capBytes)
	for i := 0; i < len(bits); i += 8 {
		var b byte
		for j := 0; j < 8; j++ {
			b = b<<1 | bits[i+j]
		}
		cw = append(cw, b)
	}
	for p := byte(0xEC); len(cw) < capBytes; p ^= 0xEC ^ 0x11 {
		cw = append(cw, p)
	}
	// 分塊、加入糾錯碼並交錯排列
	nb, ne := qrBlocks[ver], qrEcc[ver]
	short := capBytes / nb
	nShort := nb - capBytes%nb
	var ds, es [][]byte
	k := 0
	for i := 0; i < nb; i++ {
		l := short
		if i >= nShort {
			l++
		}
		ds = append(ds, cw[k:k+l])
		es = append(es, rsRemainder(cw[k:k+l], ne))
		k += l
	}
	var all []byte
	for i := 0; i <= short; i++ {
		for _, d := range ds {
			if i < len(d) {
				all = append(all, d[i])
			}
		}
	}
	for i := 0; i < ne; i++ {
		for _, e := range es {
			all = append(all, e[i])
		}
	}

	size := ver*4 + 17
	m := make([][]bool, size)
	fn := make([][]bool, size)
	for i := range m {
		m[i] = make([]bool, size)
		fn[i] = make([]bool, size)
	}
	set := func(x, y int, d bool) { m[y][x] = d; fn[y][x] = true }
	abs := func(a int) int {
		if a < 0 {
			return -a
		}
		return a
	}
	max := func(a, b int) int {
		if a > b {
			return a
		}
		return b
	}
	for i := 0; i < size; i++ {
		set(6, i, i%2 == 0)
		set(i, 6, i%2 == 0)
	}
	for _, c := range [][2]int{{3, 3}, {size - 4, 3}, {3, size - 4}} {
		for dy := -4; dy <= 4; dy++ {
			for dx := -4; dx <= 4; dx++ {
				x, y := c[0]+dx, c[1]+dy
				if x >= 0 && x < size && y >= 0 && y < size {
					d := max(abs(dx), abs(dy))
					set(x, y, d != 2 && d != 4)
				}
			}
		}
	}
	al := qrAlign[ver]
	for i, ax := range al {
		for j, ay := range al {
			if (i == 0 && j == 0) || (i == 0 && j == len(al)-1) || (i == len(al)-1 && j == 0) {
				continue
			}
			for dy := -2; dy <= 2; dy++ {
				for dx := -2; dx <= 2; dx++ {
					set(ax+dx, ay+dy, max(abs(dx), abs(dy)) != 1)
				}
			}
		}
	}
	format := func(mask int) {
		d := mask // 容錯等級 M 的格式位元為 00
		r := d
		for i := 0; i < 10; i++ {
			r = (r << 1) ^ ((r >> 9) * 0x537)
		}
		b := (d<<10 | r) ^ 0x5412
		g := func(i int) bool { return (b>>uint(i))&1 != 0 }
		for i := 0; i <= 5; i++ {
			set(8, i, g(i))
		}
		set(8, 7, g(6))
		set(8, 8, g(7))
		set(7, 8, g(8))
		for i := 9; i < 15; i++ {
			set(14-i, 8, g(i))
		}
		for i := 0; i < 8; i++ {
			set(size-1-i, 8, g(i))
		}
		for i := 8; i < 15; i++ {
			set(8, size-15+i, g(i))
		}
		set(8, size-8, true)
	}
	format(0)
	if ver >= 7 {
		r := ver
		for i := 0; i < 12; i++ {
			r = (r << 1) ^ ((r >> 11) * 0x1F25)
		}
		b := ver<<12 | r
		for i := 0; i < 18; i++ {
			d := (b>>uint(i))&1 != 0
			set(size-11+i%3, i/3, d)
			set(i/3, size-11+i%3, d)
		}
	}
	i := 0
	for right := size - 1; right >= 1; right -= 2 {
		if right == 6 {
			right = 5
		}
		for v := 0; v < size; v++ {
			for j := 0; j < 2; j++ {
				x := right - j
				y := v
				if (right+1)&2 == 0 {
					y = size - 1 - v
				}
				if !fn[y][x] && i < len(all)*8 {
					m[y][x] = (all[i>>3]>>uint(7-i&7))&1 != 0
					i++
				}
			}
		}
	}
	apply := func(mask int) {
		for y := 0; y < size; y++ {
			for x := 0; x < size; x++ {
				var inv bool
				switch mask {
				case 0:
					inv = (x+y)%2 == 0
				case 1:
					inv = y%2 == 0
				case 2:
					inv = x%3 == 0
				case 3:
					inv = (x+y)%3 == 0
				case 4:
					inv = (x/3+y/2)%2 == 0
				case 5:
					inv = x*y%2+x*y%3 == 0
				case 6:
					inv = (x*y%2+x*y%3)%2 == 0
				case 7:
					inv = ((x+y)%2+x*y%3)%2 == 0
				}
				if inv && !fn[y][x] {
					m[y][x] = !m[y][x]
				}
			}
		}
	}
	best, bestP := 0, 1<<30
	for k := 0; k < 8; k++ {
		apply(k)
		format(k)
		if p := qrPenalty(m); p < bestP {
			best, bestP = k, p
		}
		apply(k)
	}
	apply(best)
	format(best)
	return m, nil
}

func qrPenalty(m [][]bool) int {
	n, p, dark := len(m), 0, 0
	finder := []bool{true, false, true, true, true, false, true}
	for pass := 0; pass < 2; pass++ {
		at := func(a, b int) bool {
			if pass == 0 {
				return m[a][b]
			}
			return m[b][a]
		}
		for a := 0; a < n; a++ {
			run := 1
			for b := 1; b <= n; b++ {
				if b < n && at(a, b) == at(a, b-1) {
					run++
					continue
				}
				if run >= 5 {
					p += run - 2
				}
				run = 1
			}
			for b := 0; b+7 <= n; b++ {
				ok := true
				for k := range finder {
					if at(a, b+k) != finder[k] {
						ok = false
						break
					}
				}
				if !ok {
					continue
				}
				light := func(from, to int) bool {
					for k := from; k < to; k++ {
						if k >= 0 && k < n && at(a, k) {
							return false
						}
					}
					return true
				}
				if light(b-4, b) || light(b+7, b+11) {
					p += 40
				}
			}
		}
	}
	for y := 0; y < n; y++ {
		for x := 0; x < n; x++ {
			if m[y][x] {
				dark++
			}
			if x+1 < n && y+1 < n && m[y][x] == m[y][x+1] && m[y][x] == m[y+1][x] && m[y][x] == m[y+1][x+1] {
				p += 3
			}
		}
	}
	d := dark*20 - n*n*10
	if d < 0 {
		d = -d
	}
	return p + d/(n*n)*10
}

func qrPNG(text string, target int) ([]byte, error) {
	m, err := qrEncode(text)
	if err != nil {
		return nil, err
	}
	n := len(m) + 8
	s := target / n
	if s < 1 {
		s = 1
	}
	img := image.NewPaletted(image.Rect(0, 0, n*s, n*s), color.Palette{color.White, color.Black})
	for y := range m {
		for x := range m {
			if m[y][x] {
				for a := 0; a < s; a++ {
					for b := 0; b < s; b++ {
						img.SetColorIndex((x+4)*s+a, (y+4)*s+b, 1)
					}
				}
			}
		}
	}
	var buf bytes.Buffer
	err = png.Encode(&buf, img)
	return buf.Bytes(), err
}
