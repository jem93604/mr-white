// Game-wide limits and the default room settings.
// Change numbers here and nowhere else.

namespace MrWhite.GameCore;

public static class Limits
{
    public const int MinPlayers = 3;
    public const int MaxPlayers = 12;
    public const int MaxUndercover = 3;
    public const int MaxMrWhite = 2;
    public const int MinSpecial = 1;
    public const int MaxNameLength = 20;

    // The word category meaning "pick from every category".
    public const string AllCategory = "All";
}

public static class Defaults
{
    public static Settings CreateSettings()
    {
        return new Settings
        {
            PlayerCount = 6,
            UndercoverCount = 1,
            MrWhiteCount = 1,
            Category = Limits.AllCategory,
            MrWhiteHints = false
        };
    }
}
