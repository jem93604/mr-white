// Tests for Phase 2 themes studio, festival special packs, and runtime config endpoints.

using System.Net;
using System.Text.Json.Nodes;

namespace MrWhite.Server.Tests;

public class AdminThemesAndSpecialsTests
{
    [Fact]
    public async Task GetAdminThemes_ReturnsSeededPresetsWithDefaultActive()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage res, JsonNode? body) = await api.SendAsync(HttpMethod.Get, "/api/admin/themes");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.NotNull(body);
        JsonArray themes = body!["themes"]!.AsArray();
        Assert.True(themes.Count >= 6);
        Assert.NotNull(body["activeThemeId"]);
        Assert.Contains(themes, t => t!["slug"]!.GetValue<string>() == "onam-harvest");
        Assert.Contains(themes, t => t!["slug"]!.GetValue<string>() == "diwali-lights");
    }

    [Fact]
    public async Task CreateDuplicateActivateAndDeleteTheme_WorksEndToEnd()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage createRes, JsonNode? created) = await api.SendAsync(
            HttpMethod.Post,
            "/api/admin/themes",
            new
            {
                name = "Neon Sunset",
                description = "Warm sunset vibes",
                mode = "festival",
                particleStyle = "confetti",
                bannerText = "Sunset Party Live!",
                accentEmoji = "🌅",
                tokens = new
                {
                    bg = "#1e122b",
                    bgDeep = "#12091d",
                    panel = "#2c1a3d",
                    panel2 = "#3b2350",
                    panel3 = "#4d2f68",
                    cream = "#fff3e6",
                    mint = "#3be8b0",
                    coral = "#ff5f6d",
                    yellow = "#ffc371",
                    violet = "#a770ef",
                    lavender = "#f6c6ea",
                    muted = "#e4d2f2",
                }
            });

        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        string id = created!["id"]!.GetValue<string>();

        (HttpResponseMessage actRes, _) = await api.SendAsync(HttpMethod.Post, $"/api/admin/themes/{id}/activate");
        Assert.Equal(HttpStatusCode.OK, actRes.StatusCode);

        // Runtime config now serves Neon Sunset!
        (HttpResponseMessage rtRes, JsonNode? rtBody) = await api.SendAsync(HttpMethod.Get, "/api/catalog/runtime");
        Assert.Equal(HttpStatusCode.OK, rtRes.StatusCode);
        Assert.Equal(id, rtBody!["activeTheme"]!["id"]!.GetValue<string>());
        Assert.Equal("confetti", rtBody["activeTheme"]!["particleStyle"]!.GetValue<string>());

        // Duplicate creates an inactive copy.
        (HttpResponseMessage dupRes, JsonNode? dup) = await api.SendAsync(HttpMethod.Post, $"/api/admin/themes/{id}/duplicate");
        Assert.Equal(HttpStatusCode.Created, dupRes.StatusCode);
        Assert.False(dup!["isActive"]!.GetValue<bool>());
        string dupId = dup["id"]!.GetValue<string>();

        // Delete copy succeeds.
        (HttpResponseMessage delRes, _) = await api.SendAsync(HttpMethod.Delete, $"/api/admin/themes/{dupId}");
        Assert.Equal(HttpStatusCode.OK, delRes.StatusCode);

        // Delete active custom theme falls back to Midnight Spy.
        (HttpResponseMessage delActiveRes, _) = await api.SendAsync(HttpMethod.Delete, $"/api/admin/themes/{id}");
        Assert.Equal(HttpStatusCode.OK, delActiveRes.StatusCode);

        (_, JsonNode? rtAfter) = await api.SendAsync(HttpMethod.Get, "/api/catalog/runtime");
        Assert.Equal("midnight-spy", rtAfter!["activeTheme"]!["slug"]!.GetValue<string>());
    }

    [Fact]
    public async Task ThemeValidation_RejectsInvalidHexAndBuiltinDelete()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage badHex, _) = await api.SendAsync(
            HttpMethod.Post,
            "/api/admin/themes",
            new
            {
                name = "Bad Color",
                tokens = new { bg = "not-a-hex" }
            });
        Assert.Equal(HttpStatusCode.BadRequest, badHex.StatusCode);

        (_, JsonNode? list) = await api.SendAsync(HttpMethod.Get, "/api/admin/themes");
        string builtinId = list!["themes"]!.AsArray().First(t => t!["isBuiltin"]!.GetValue<bool>())!["id"]!.GetValue<string>();
        (HttpResponseMessage delBuiltin, _) = await api.SendAsync(HttpMethod.Delete, $"/api/admin/themes/{builtinId}");
        Assert.Equal(HttpStatusCode.BadRequest, delBuiltin.StatusCode);
    }

    [Fact]
    public async Task SpecialPacks_CreateToggleAddWordAndReflectInRuntime()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage createRes, JsonNode? pack) = await api.SendAsync(
            HttpMethod.Post,
            "/api/admin/specials",
            new
            {
                title = "Eid Celebration",
                category = "Eid Special",
                badgeLabel = "Festival",
                description = "Festive sweets and celebrations",
                emoji = "🌙",
                accentColor = "#4be0a2",
                isFeatured = true,
            });
        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        string packId = pack!["id"]!.GetValue<string>();

        (HttpResponseMessage wordRes, JsonNode? word) = await api.SendAsync(
            HttpMethod.Post,
            $"/api/admin/specials/{packId}/words",
            new { a = "sheer khurma", b = "sevai" });
        Assert.Equal(HttpStatusCode.Created, wordRes.StatusCode);
        Assert.Equal(packId, word!["packId"]!.GetValue<string>());

        (_, JsonNode? rt) = await api.SendAsync(HttpMethod.Get, "/api/catalog/runtime");
        Assert.Contains(rt!["activeSpecials"]!.AsArray(), s => s!["id"]!.GetValue<string>() == packId);
        Assert.Contains(rt["categories"]!.AsArray(), c => c!.GetValue<string>() == "Eid Special");

        (HttpResponseMessage toggleRes, JsonNode? toggled) = await api.SendAsync(HttpMethod.Post, $"/api/admin/specials/{packId}/toggle");
        Assert.Equal(HttpStatusCode.OK, toggleRes.StatusCode);
        Assert.False(toggled!["isActive"]!.GetValue<bool>());

        (_, JsonNode? rtAfter) = await api.SendAsync(HttpMethod.Get, "/api/catalog/runtime");
        Assert.DoesNotContain(rtAfter!["activeSpecials"]!.AsArray(), s => s!["id"]!.GetValue<string>() == packId);
    }
}
