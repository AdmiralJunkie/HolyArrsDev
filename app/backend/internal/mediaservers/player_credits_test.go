package mediaservers

import "testing"

func TestOutroStart(t *testing.T) {
	for _, c := range []struct {
		name string
		body string
		want int64
	}{
		{"named", `{"Items":[{"Type":"Intro","StartTicks":100,"EndTicks":200},{"Type":"Outro","StartTicks":25000000000,"EndTicks":26000000000}]}`, 25000000000},
		{"numbered", `{"Items":[{"Type":4,"StartTicks":30000000000}]}`, 30000000000},
		{"the first of two", `{"Items":[{"Type":"Outro","StartTicks":900},{"Type":"Outro","StartTicks":500}]}`, 500},
		{"none", `{"Items":[{"Type":"Intro","StartTicks":100}],"TotalRecordCount":1}`, 0},
		{"empty", `{"Items":[]}`, 0},
		{"not json", `<html>`, 0},
		{"at zero", `{"Items":[{"Type":"Outro","StartTicks":0}]}`, 0},
	} {
		if got := outroStart([]byte(c.body)); got != c.want {
			t.Errorf("%s: got %d, want %d", c.name, got, c.want)
		}
	}
}
