using MrWhite.GameCore;

namespace MrWhite.GameCore.Tests;

public class WordsTests
{
    private static string Norm(string value)
    {
        return value.Trim().ToLowerInvariant();
    }

    [Fact]
    public void All_HasAtLeastOneHundredPairs()
    {
        Assert.True(Words.All.Count >= 100);
    }

    [Fact]
    public void All_HasExactlyTheExportedWordCount()
    {
        // The exported words.json currently has 125 pairs.
        Assert.Equal(125, Words.All.Count);
    }

    [Fact]
    public void EveryPair_HasNonEmptyTrimmedWords()
    {
        foreach (WordPair pair in Words.All)
        {
            Assert.NotNull(pair.A);
            Assert.NotNull(pair.B);
            Assert.True(pair.A.Trim().Length > 0);
            Assert.True(pair.B.Trim().Length > 0);
        }
    }

    [Fact]
    public void NoPair_HasIdenticalWordsIgnoringCaseAndSpaces()
    {
        foreach (WordPair pair in Words.All)
        {
            Assert.NotEqual(Norm(pair.A), Norm(pair.B));
        }
    }

    [Fact]
    public void NoWord_AppearsTwiceAcrossAllPairs()
    {
        Dictionary<string, WordPair> seen = new Dictionary<string, WordPair>();
        foreach (WordPair pair in Words.All)
        {
            foreach (string word in new string[] { pair.A, pair.B })
            {
                string key = Norm(word);
                Assert.False(seen.ContainsKey(key), "Duplicate word \"" + word + "\"");
                seen[key] = pair;
            }
        }

        // 2 unique words per pair.
        Assert.Equal(Words.All.Count * 2, seen.Count);
    }

    [Fact]
    public void All_UseOnlyKnownCategories()
    {
        HashSet<string> known = new HashSet<string>(Words.Categories);
        foreach (WordPair pair in Words.All)
        {
            Assert.Contains(pair.Category, known);
        }
    }

    [Fact]
    public void Categories_MatchDistinctCategoriesInFirstAppearanceOrder()
    {
        List<string> distinct = new List<string>();
        HashSet<string> seen = new HashSet<string>();
        foreach (WordPair pair in Words.All)
        {
            if (!seen.Contains(pair.Category))
            {
                seen.Add(pair.Category);
                distinct.Add(pair.Category);
            }
        }

        Assert.Equal(distinct, Words.Categories);

        HashSet<string> unique = new HashSet<string>(Words.Categories);
        Assert.Equal(Words.Categories.Count, unique.Count);

        foreach (string category in Words.Categories)
        {
            Assert.NotNull(category);
            Assert.Equal(category.Trim(), category);
            Assert.True(category.Length > 0);
        }
    }

    [Fact]
    public void EveryCategory_HasAtLeastOnePair()
    {
        foreach (string category in Words.Categories)
        {
            bool found = false;
            foreach (WordPair pair in Words.All)
            {
                if (pair.Category == category)
                {
                    found = true;
                    break;
                }
            }
            Assert.True(found);
        }
    }

    [Fact]
    public void EveryPair_HasNonEmptyHintThatDoesNotRevealEitherWord()
    {
        foreach (WordPair pair in Words.All)
        {
            Assert.NotNull(pair.Hint);
            Assert.Equal(pair.Hint.Trim(), pair.Hint);
            Assert.True(pair.Hint.Length > 0);

            foreach (string word in new string[] { pair.A, pair.B })
            {
                string pattern = @"\b" + System.Text.RegularExpressions.Regex.Escape(Norm(word)) + @"\b";
                bool leaks = System.Text.RegularExpressions.Regex.IsMatch(
                    Norm(pair.Hint),
                    pattern,
                    System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                Assert.False(leaks, "Hint \"" + pair.Hint + "\" leaks word \"" + word + "\"");
            }
        }
    }
}
