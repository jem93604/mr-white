// Tests for rate limiting and CORS behaviour.

using System.Net;
using System.Text.Json.Nodes;

namespace MrWhite.Server.Tests;

public class HardeningTests
{
    [Fact]
    public async Task CreateRateLimit_Returns429WithJsonError()
    {
        Dictionary<string, string?> overrides = new Dictionary<string, string?>();
        overrides["RateLimits:CreatePerMinute"] = "2";

        using MrWhiteFactory factory = new MrWhiteFactory(overrides);
        TestApi api = new TestApi(factory.CreateClient());

        await api.CreateRoomAsync("One");
        await api.CreateRoomAsync("Two");

        (HttpResponseMessage third, JsonNode? body) =
            await api.SendAsync(HttpMethod.Post, "/api/rooms", new { name = "Three" });

        Assert.Equal(429, (int)third.StatusCode);
        Assert.Equal("Too many requests. Please wait a moment.", TestJson.Text(body, "error"));
    }

    [Fact]
    public async Task Cors_AllowsConfiguredOriginWithCredentialsAndRejectsOthers()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        HttpClient http = factory.CreateClient();

        HttpRequestMessage allowedRequest = new HttpRequestMessage(HttpMethod.Get, "/api/health");
        allowedRequest.Headers.Add("Origin", "https://localhost");
        HttpResponseMessage allowedResponse = await http.SendAsync(allowedRequest);

        Assert.Equal(HttpStatusCode.OK, allowedResponse.StatusCode);
        Assert.True(allowedResponse.Headers.Contains("Access-Control-Allow-Origin"));
        string originHeader = string.Empty;
        foreach (string value in allowedResponse.Headers.GetValues("Access-Control-Allow-Origin"))
        {
            originHeader = value;
        }
        Assert.Equal("https://localhost", originHeader);
        Assert.True(allowedResponse.Headers.Contains("Access-Control-Allow-Credentials"));

        HttpRequestMessage badRequest = new HttpRequestMessage(HttpMethod.Get, "/api/health");
        badRequest.Headers.Add("Origin", "https://evil.example");
        HttpResponseMessage badResponse = await http.SendAsync(badRequest);

        Assert.False(badResponse.Headers.Contains("Access-Control-Allow-Origin"));
    }
}
