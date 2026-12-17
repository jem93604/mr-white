// Scoring rules: the winning side gets its points, everyone else gets 0.
// Nobody ever loses points.

namespace MrWhite.GameCore;

public static class Scoring
{
    public const int CivilianPoints = 2;
    public const int UndercoverPoints = 4;
    public const int MrWhitePoints = 6;

    // Points a single role earns for a given outcome.
    public static int PointsForRole(Role role, Outcome outcome)
    {
        if (outcome == Outcome.Civilians && role == Role.Civilian)
        {
            return CivilianPoints;
        }

        if (outcome == Outcome.Undercover && role == Role.Undercover)
        {
            return UndercoverPoints;
        }

        if (outcome == Outcome.MrWhite && role == Role.MrWhite)
        {
            return MrWhitePoints;
        }

        return 0;
    }
}
