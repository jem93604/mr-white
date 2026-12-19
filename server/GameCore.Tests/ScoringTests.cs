using MrWhite.GameCore;

namespace MrWhite.GameCore.Tests;

public class ScoringTests
{
    private static Role[] AllRoles()
    {
        return new Role[] { Role.Civilian, Role.Undercover, Role.MrWhite };
    }

    private static Outcome[] AllOutcomes()
    {
        return new Outcome[] { Outcome.Civilians, Outcome.Undercover, Outcome.MrWhite };
    }

    [Fact]
    public void ScoringConstants_AwardTwoFourSix()
    {
        Assert.Equal(2, Scoring.CivilianPoints);
        Assert.Equal(4, Scoring.UndercoverPoints);
        Assert.Equal(6, Scoring.MrWhitePoints);
    }

    [Fact]
    public void PointsForRole_GivesWinningRoleItsPointsAndEveryoneElseZero()
    {
        foreach (Outcome outcome in AllOutcomes())
        {
            foreach (Role role in AllRoles())
            {
                int expected = 0;

                if (outcome == Outcome.Civilians && role == Role.Civilian)
                {
                    expected = 2;
                }
                else if (outcome == Outcome.Undercover && role == Role.Undercover)
                {
                    expected = 4;
                }
                else if (outcome == Outcome.MrWhite && role == Role.MrWhite)
                {
                    expected = 6;
                }

                Assert.Equal(expected, Scoring.PointsForRole(role, outcome));
            }
        }
    }

    [Fact]
    public void PointsForRole_NeverAwardsNegativePoints()
    {
        foreach (Outcome outcome in AllOutcomes())
        {
            foreach (Role role in AllRoles())
            {
                Assert.True(Scoring.PointsForRole(role, outcome) >= 0);
            }
        }
    }
}
