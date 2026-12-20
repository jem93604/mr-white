// Tests for Phase 1 dynamic word catalog and /api/admin/words endpoints.

using System.Net;
using System.Text.Json.Nodes;
using MrWhite.GameCore;

namespace MrWhite.Server.Tests;

public class AdminWordsTests
{
    [Fact]
    public async Task GetAdminWords_ReturnsSeededBuiltinsAndStats()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage response, JsonNode? body) = await api.SendAsync(HttpMethod.Get, "/api/admin/words");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(body);
        JsonArray words = body!["words"]!.AsArray();
        Assert.Equal(Words.All.Count, body["stats"]!["builtinPairs"]!.GetValue<int>());
        Assert.Equal(words.Count, body["stats"]!["activePairs"]!.GetValue<int>());
        Assert.True(body["stats"]!["customPairs"]!.GetValue<int>() >= 16); // seeded festival packs
        Assert.True(body["stats"]!["categoriesCount"]!.GetValue<int>() >= Words.Categories.Count);
    }

    [Fact]
    public async Task AddWord_AppearsInCatalogCategoriesAndOnlineRooms()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage createRes, JsonNode? created) = await api.SendAsync(
            HttpMethod.Post,
            "/api/admin/words",
            new { category = "SciFi", a = "lightsaber", b = "phaser" });

        Assert.Equal(HttpStatusCode.Created, createRes.StatusCode);
        Assert.NotNull(created);
        string id = created!["id"]!.GetValue<string>();
        Assert.False(created["isBuiltin"]!.GetValue<bool>());
        Assert.True(created["isActive"]!.GetValue<bool>());

        // New category shows up in /api/categories and public catalog.
        (HttpResponseMessage catRes, JsonNode? catBody) = await api.SendAsync(HttpMethod.Get, "/api/categories");
        Assert.Equal(HttpStatusCode.OK, catRes.StatusCode);
        List<string> categories = catBody!["categories"]!.AsArray().Select(n => n!.GetValue<string>()).ToList();
        Assert.Contains("SciFi", categories);

        // Online room can use the brand new category immediately.
        TestPlayer host = await api.CreateRoomAsync("Alice", new
        {
            playerCount = 3,
            undercoverCount = 1,
            mrWhiteCount = 0,
            category = "SciFi",
        });
        await api.JoinAsync(host.RoomCode, "Bob");
        await api.JoinAsync(host.RoomCode, "Cara");
        (HttpResponseMessage startRes, _) = await api.SendAsync(HttpMethod.Post, $"/api/rooms/{host.RoomCode}/start", token: host.Token);
        Assert.Equal(HttpStatusCode.OK, startRes.StatusCode);

        // Delete the custom word removes it permanently.
        (HttpResponseMessage delRes, JsonNode? delBody) = await api.SendAsync(HttpMethod.Delete, $"/api/admin/words/{id}");
        Assert.Equal(HttpStatusCode.OK, delRes.StatusCode);
        Assert.True(delBody!["removedPermanently"]!.GetValue<bool>());

        (HttpResponseMessage catResAfter, JsonNode? catBodyAfter) = await api.SendAsync(HttpMethod.Get, "/api/categories");
        Assert.Equal(HttpStatusCode.OK, catResAfter.StatusCode);
        List<string> categoriesAfter = catBodyAfter!["categories"]!.AsArray().Select(n => n!.GetValue<string>()).ToList();
        Assert.DoesNotContain("SciFi", categoriesAfter);
    }

    [Fact]
    public async Task AddWord_RejectsDuplicatesIdenticalAndReservedCategory()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        // Identical pair
        (HttpResponseMessage sameRes, _) = await api.SendAsync(
            HttpMethod.Post, "/api/admin/words", new { category = "Test", a = "Moon", b = " moon " });
        Assert.Equal(HttpStatusCode.BadRequest, sameRes.StatusCode);

        // Reserved "All" category
        (HttpResponseMessage reservedRes, _) = await api.SendAsync(
            HttpMethod.Post, "/api/admin/words", new { category = Limits.AllCategory, a = "zephyr", b = "breeze" });
        Assert.Equal(HttpStatusCode.BadRequest, reservedRes.StatusCode);

        // Existing built-in word duplicate ("coffee" already in Food)
        (HttpResponseMessage dupRes, _) = await api.SendAsync(
            HttpMethod.Post, "/api/admin/words", new { category = "Drinks", a = "COFFEE", b = "espresso" });
        Assert.Equal(HttpStatusCode.Conflict, dupRes.StatusCode);
    }

    [Fact]
    public async Task DeleteBuiltin_SoftDeactivatesAndResetRestores()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (_, JsonNode? initialPub) = await api.SendAsync(HttpMethod.Get, "/api/catalog/words");
        int initialActive = initialPub!["words"]!.AsArray().Count;

        (_, JsonNode? list) = await api.SendAsync(HttpMethod.Get, "/api/admin/words?search=coffee");
        string coffeeId = list!["words"]![0]!["id"]!.GetValue<string>();

        (HttpResponseMessage delRes, JsonNode? delBody) = await api.SendAsync(HttpMethod.Delete, $"/api/admin/words/{coffeeId}");
        Assert.Equal(HttpStatusCode.OK, delRes.StatusCode);
        Assert.False(delBody!["removedPermanently"]!.GetValue<bool>());
        Assert.False(delBody["word"]!["isActive"]!.GetValue<bool>());

        // Public catalog excludes deactivated built-in word.
        (_, JsonNode? pubBody) = await api.SendAsync(HttpMethod.Get, "/api/catalog/words");
        Assert.Equal(initialActive - 1, pubBody!["words"]!.AsArray().Count);

        // Reset defaults brings it right back.
        (HttpResponseMessage resetRes, JsonNode? resetBody) = await api.SendAsync(HttpMethod.Post, "/api/admin/words/reset-defaults");
        Assert.Equal(HttpStatusCode.OK, resetRes.StatusCode);
        Assert.Equal(1, resetBody!["restoredCount"]!.GetValue<int>());
        Assert.Equal(initialActive, resetBody["stats"]!["activePairs"]!.GetValue<int>());
    }

    [Fact]
    public async Task BulkImport_AddsValidAndReportsInvalidRows()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage res, JsonNode? body) = await api.SendAsync(
            HttpMethod.Post,
            "/api/admin/words/bulk",
            new
            {
                items = new object[]
                {
                    new { category = "Space", a = "comet", b = "asteroid" },
                    new { category = "Space", a = "galaxy", b = "nebula" },
                    new { category = "Space", a = "coffee", b = "latte" }, // duplicate built-in
                    new { category = "Space", a = "star", b = "star" },    // identical
                }
            });

        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal(2, body!["addedCount"]!.GetValue<int>());
        Assert.Equal(2, body["skippedCount"]!.GetValue<int>());
        Assert.Equal(2, body["errors"]!.AsArray().Count);
    }

    [Fact]
    public async Task UpdateWord_EditsFieldsAndTogglesActive()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        (_, JsonNode? created) = await api.SendAsync(
            HttpMethod.Post, "/api/admin/words", new { category = "Tech", a = "quantum", b = "photon" });
        string id = created!["id"]!.GetValue<string>();

        (HttpResponseMessage updRes, JsonNode? updated) = await api.SendAsync(
            HttpMethod.Put,
            $"/api/admin/words/{id}",
            new { category = "Science", a = "qubit", b = "boson", isActive = false });

        Assert.Equal(HttpStatusCode.OK, updRes.StatusCode);
        Assert.Equal("Science", updated!["category"]!.GetValue<string>());
        Assert.Equal("qubit", updated["a"]!.GetValue<string>());
        Assert.False(updated["isActive"]!.GetValue<bool>());
    }
}
