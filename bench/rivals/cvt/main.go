package main

import (
	"bufio"
	"fmt"
	"image/color"
	"io"
	"os"
	"strconv"
	"strings"

	cvt "charm.land/cvt"
	"github.com/charmbracelet/x/ansi"
)

func col(c color.Color) string {
	switch c := c.(type) {
	case nil:
		return "-"
	case ansi.BasicColor:
		return fmt.Sprintf("p%d", uint8(c))
	case ansi.IndexedColor:
		return fmt.Sprintf("p%d", uint8(c))
	}
	r, g, b, _ := c.RGBA()
	return fmt.Sprintf("#%02x%02x%02x", r>>8, g>>8, b>>8)
}

func main() {
	cols, _ := strconv.Atoi(os.Args[1])
	rows, _ := strconv.Atoi(os.Args[2])
	flag := ""
	if len(os.Args) > 4 {
		flag = os.Args[4]
	}
	f, err := os.Open(os.Args[3])
	if err != nil {
		panic(err)
	}
	t := cvt.NewEmulator(cols, rows) // 10,000 lines of scrollback by default
	go io.Copy(io.Discard, t)        // replies: the README says they must be read
	buf := make([]byte, 65536)
	for {
		n, err := f.Read(buf)
		if n > 0 {
			t.Write(buf[:n])
		}
		if err != nil {
			break
		}
	}
	if flag == "-q" {
		return
	}
	t.WriteString("\x1b[?2026l") // the getters show a held-back frame until synchronized output ends
	w := bufio.NewWriter(os.Stdout)
	defer w.Flush()
	for y := range rows {
		var line strings.Builder
		for x := 0; x < cols; {
			c := t.CellAt(x, y)
			s, n := c.Content, max(c.Width, 1)
			if s == "" {
				s = " "
			}
			if flag != "-s" {
				line.WriteString(s)
				x += n
				continue
			}
			var cps []string
			for _, r := range s {
				cps = append(cps, fmt.Sprintf("%x", r))
			}
			a := ""
			for i, l := range []string{"b", "d", "i"} {
				if c.Style.Attrs&(1<<i) != 0 {
					a += l
				}
			}
			if c.Style.Underline != 0 {
				a += fmt.Sprintf("u%d", c.Style.Underline)
			}
			for i, l := range []string{"k", "k", "r", "h", "s"} {
				if c.Style.Attrs&(8<<i) != 0 {
					a += l
				}
			}
			if a == "" {
				a = "-"
			}
			fmt.Fprintf(w, "%d %d %d %s %s %s %s\n", y, x, n, strings.Join(cps, "+"), col(c.Style.Fg), col(c.Style.Bg), a)
			x += n
		}
		if flag != "-s" {
			fmt.Fprintln(w, strings.TrimRight(line.String(), " "))
		}
	}
	p := t.CursorPosition()
	fmt.Fprintf(w, "cursor %d %d\n", p.Y, p.X)
}
