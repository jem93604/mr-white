// One person inside a room. The token is their secret; the id is public.

using System.Security.Cryptography;

namespace MrWhite.Server;

public class RoomPlayer
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string Token { get; set; } = TokenGenerator.CreateToken();
    public string Name { get; set; } = string.Empty;
    public string? AccountId { get; set; }
    public bool IsHost { get; set; }
    public bool IsAlive { get; set; } = true;
    public bool HasSeenCard { get; set; }

    // SignalR connection ids. A player may be connected from more than one device.
    public HashSet<string> Connections { get; set; } = new HashSet<string>();
}

public static class TokenGenerator
{
    // 32 random bytes, base64url encoded (letters, digits, '-' and '_' only).
    public static string CreateToken()
    {
        byte[] bytes = RandomNumberGenerator.GetBytes(32);
        string base64 = Convert.ToBase64String(bytes);
        string urlSafe = base64.Replace('+', '-').Replace('/', '_').TrimEnd('=');
        return urlSafe;
    }
}
