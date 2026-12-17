// Loads the word list that was exported from src/data/words.ts into an embedded resource.
// The list is read once, the first time Words.All or Words.Categories is used.

using System.Reflection;
using System.Text.Json;

namespace MrWhite.GameCore;

public static class Words
{
    public static List<WordPair> All { get; private set; } = new List<WordPair>();

    // Distinct categories in the order they first appear in the word list.
    public static List<string> Categories { get; private set; } = new List<string>();

    // A static constructor runs automatically once before the class is first used.
    static Words()
    {
        Assembly assembly = Assembly.GetExecutingAssembly();
        string? resourceName = null;

        foreach (string name in assembly.GetManifestResourceNames())
        {
            if (name.EndsWith("words.json", StringComparison.Ordinal))
            {
                resourceName = name;
                break;
            }
        }

        if (resourceName == null)
        {
            throw new InvalidOperationException("Could not find the embedded word list words.json.");
        }

        using Stream? stream = assembly.GetManifestResourceStream(resourceName);
        if (stream == null)
        {
            throw new InvalidOperationException("Could not open the embedded word list words.json.");
        }

        List<WordPair>? loaded;
        try
        {
            // PropertyNameCaseInsensitive lets lowercase JSON keys fill the capitalized C# properties.
            JsonSerializerOptions options = new JsonSerializerOptions
            {
                PropertyNameCaseInsensitive = true
            };
            loaded = JsonSerializer.Deserialize<List<WordPair>>(stream, options);
        }
        catch (JsonException ex)
        {
            throw new InvalidOperationException("The embedded word list words.json is corrupt.", ex);
        }

        if (loaded == null)
        {
            throw new InvalidOperationException("The embedded word list words.json is empty.");
        }

        All = loaded;

        List<string> categories = new List<string>();
        HashSet<string> seen = new HashSet<string>();
        foreach (WordPair pair in All)
        {
            if (!seen.Contains(pair.Category))
            {
                seen.Add(pair.Category);
                categories.Add(pair.Category);
            }
        }
        Categories = categories;
    }
}
