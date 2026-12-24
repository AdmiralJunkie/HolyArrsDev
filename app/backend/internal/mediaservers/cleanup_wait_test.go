package mediaservers

import (
	"context"
	"testing"
	"time"

	domain "github.com/HolyArrs/holyarrs/app/backend/internal/core/model"
)

const waitDay = 24 * time.Hour

// Changing a rule's wait: a longer one reaches the titles already on Leaving
// soon, counted from the day they were picked; a shorter one leaves them the
// date they were shown, so nothing goes without its notice.
func TestCleanupWaitChanged(t *testing.T) {
	for _, c := range []struct {
		name       string
		from, to   int
		leaves     int // days after the mark
		early, due int // days after the mark of a run that keeps it, and of one that deletes it
	}{
		{"longer", 3, 30, 30, 4, 31},
		{"longer than no days left", 3, 4, 4, 3, 5},
		{"shorter keeps the date shown", 30, 3, 30, 4, 31},
		{"no wait keeps the date shown", 7, 0, 7, 6, 8},
		{"not changed", 7, 7, 7, 6, 8},
	} {
		t.Run(c.name, func(t *testing.T) {
			w, movie, cl, calls := cleanupWorld(t, 4)
			ctx := context.Background()
			start := time.Now().UTC().Add(time.Hour)
			at := func(days int) { cl.Now = func() time.Time { return start.AddDate(0, 0, days).Add(time.Minute) } }
			cl.Now = func() time.Time { return start }
			rule := saveRule(t, w, CleanupRule{GraceDays: c.from, Conditions: CleanupConditions{LastWatchedDays: intp(0)}})
			if res, err := cl.Run(ctx, domain.System); err != nil || res.Marked != 1 {
				t.Fatalf("first run: %+v %v", res, err)
			}
			rule.GraceDays = c.to
			if err := updateCleanupRule(ctx, w.s, &rule, domain.System); err != nil {
				t.Fatal(err)
			}
			at(c.early)
			res, err := cl.Run(ctx, domain.System)
			if err != nil || res.Removed != 0 || res.Marked != 0 || len(*calls) != 0 {
				t.Fatalf("day %d: %+v %v", c.early, res, err)
			}
			marks, err := listCleanupMarks(ctx, w.s.Read())
			if err != nil {
				t.Fatal(err)
			}
			if m := marks[movie]; !m.MarkedAt.Equal(start) || !m.LeavesAt.Equal(start.AddDate(0, 0, c.leaves)) {
				t.Fatalf("mark %+v, want it to leave %d days after %v", m, c.leaves, start)
			}
			at(c.due)
			if res, err = cl.Run(ctx, domain.System); err != nil || res.Removed != 1 {
				t.Fatalf("day %d: %+v %v", c.due, res, err)
			}
		})
	}
}

// A title another rule picks now waits at least as long as that rule says.
func TestCleanupWaitOfTheRuleThatTakesOver(t *testing.T) {
	w, movie, c, _ := cleanupWorld(t, 4)
	ctx := context.Background()
	short := saveRule(t, w, CleanupRule{Name: "short", GraceDays: 3, Conditions: CleanupConditions{LastWatchedDays: intp(0)}})
	long := saveRule(t, w, CleanupRule{Name: "long", GraceDays: 30, Conditions: CleanupConditions{LastWatchedDays: intp(0)}})
	if res, err := c.Run(ctx, domain.System); err != nil || res.Marked != 1 {
		t.Fatalf("first run: %+v %v", res, err)
	}
	short.Conditions.LastWatchedDays = intp(3000) // no longer picks it
	if err := updateCleanupRule(ctx, w.s, &short, domain.System); err != nil {
		t.Fatal(err)
	}
	c.Now = func() time.Time { return time.Now().AddDate(0, 0, 4) }
	if res, err := c.Run(ctx, domain.System); err != nil || res.Removed != 0 || res.Unmarked != 0 {
		t.Fatalf("taken over: %+v %v", res, err)
	}
	marks, err := listCleanupMarks(ctx, w.s.Read())
	if err != nil {
		t.Fatal(err)
	}
	if m := marks[movie]; m.RuleID != long.ID || m.LeavesAt.Sub(m.MarkedAt) != 30*waitDay {
		t.Fatalf("mark %+v", m)
	}
}

// Episodes on Leaving soon follow a changed wait the same way.
func TestCleanupEpisodeWaitChanged(t *testing.T) {
	for _, c := range []struct {
		name             string
		from, to, leaves int
	}{{"longer", 3, 30, 30}, {"shorter", 30, 3, 30}} {
		t.Run(c.name, func(t *testing.T) {
			w, _, ids, cl, calls := episodeWorld(t)
			ctx := context.Background()
			rule := saveRule(t, w, CleanupRule{Kind: "show", AppliesTo: "episodes", GraceDays: c.from, Conditions: CleanupConditions{KeepNewest: intp(2)}})
			if res, err := cl.Run(ctx, domain.System); err != nil || res.Marked != 2 {
				t.Fatalf("first run: %+v %v", res, err)
			}
			rule.GraceDays = c.to
			if err := updateCleanupRule(ctx, w.s, &rule, domain.System); err != nil {
				t.Fatal(err)
			}
			cl.Now = func() time.Time { return time.Now().AddDate(0, 0, 4) }
			if res, err := cl.Run(ctx, domain.System); err != nil || res.RemovedEpisodes != 0 || len(*calls) != 0 {
				t.Fatalf("day 4: %+v %v", res, err)
			}
			marks, err := listEpisodeMarks(ctx, w.s.Read())
			if err != nil {
				t.Fatal(err)
			}
			if m := marks[ids[0]]; m.LeavesAt.Sub(m.MarkedAt) != time.Duration(c.leaves)*waitDay {
				t.Fatalf("mark %+v", m)
			}
		})
	}
}
