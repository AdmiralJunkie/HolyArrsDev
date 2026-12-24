package requests

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMakeAskBurstLimit(t *testing.T) {
	t.Parallel()
	h := &AskHandlers{
		Person: func(*http.Request) Person { return Person{UserID: 7} },
	}
	for i := 0; i < 20; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/asks", strings.NewReader(`{`))
		rec := httptest.NewRecorder()
		h.makeAsk(rec, req)
		if rec.Code == http.StatusTooManyRequests {
			t.Fatalf("makeAsk burst-limited early at request %d", i+1)
		}
	}
	req := httptest.NewRequest(http.MethodPost, "/api/v1/asks", strings.NewReader(`{`))
	rec := httptest.NewRecorder()
	h.makeAsk(rec, req)
	if rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") != "60" {
		t.Fatalf("makeAsk 21st = %d Retry-After=%q, want 429 and 60", rec.Code, rec.Header().Get("Retry-After"))
	}
}
