package apiv2

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/Silo-Server/silo-server/internal/access"
	"github.com/Silo-Server/silo-server/internal/api/handlers"
	catalogpkg "github.com/Silo-Server/silo-server/internal/catalog"
	"github.com/Silo-Server/silo-server/internal/ratingsources"
)

// Installed WeFlix apps decode a card's availability as text and drop the row
// when it is anything else.
func TestInstalledWeFlixAppsReadTextAvailability(t *testing.T) {
	view := handlers.SectionView{ID: "hero", SectionType: "anticipated", Items: []handlers.SectionItemView{
		{ContentID: "ext:tmdb:movie:1", Type: "movie", AnticipatedAvailability: "unreleased"},
		{ContentID: "series:1", Type: "series", Availability: &catalogpkg.Availability{Have: 2, Total: 3}},
	}}
	cards := func(client string) (slide, series map[string]any, badge bool) {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/v2/home/sections", nil)
		r.Header.Set("X-Silo-Client", client)
		ctx := context.WithValue(r.Context(), requestKey{}, r)
		ctx = access.SetScope(ctx, access.Scope{CardAvailability: true})
		raw, err := json.Marshal(sectionOf(ctx, view, ratingsources.Selection{}))
		if err != nil {
			t.Fatal(err)
		}
		var section struct{ Items []map[string]any }
		if err := json.Unmarshal(raw, &section); err != nil {
			t.Fatal(err)
		}
		return section.Items[0], section.Items[1], cardAvailabilityWanted(ctx)
	}

	for _, client := range []string{"weflix BRAVIA 4K VH21", "weflix iPhone"} {
		slide, series, badge := cards(client)
		if slide["availability"] != "unreleased" || slide["anticipated_availability"] != "unreleased" {
			t.Errorf("%s: slide availability = %v, anticipated = %v", client, slide["availability"], slide["anticipated_availability"])
		}
		if got, sent := series["availability"]; sent || badge {
			t.Errorf("%s: got the badge object %v (counted: %v)", client, got, badge)
		}
	}

	slide, series, badge := cards("Silo Web")
	if _, sent := slide["availability"]; sent || slide["anticipated_availability"] != "unreleased" {
		t.Errorf("web slide = %v", slide)
	}
	if got, _ := series["availability"].(map[string]any); got["have"] != 2.0 || got["total"] != 3.0 || !badge {
		t.Errorf("web series availability = %v (counted: %v)", series["availability"], badge)
	}
}
