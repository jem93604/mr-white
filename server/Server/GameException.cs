// A GameException carries an HTTP status code and a readable message.
// Endpoints throw it when a request breaks a rule; middleware turns it into JSON.

namespace MrWhite.Server;

public class GameException : Exception
{
    public int StatusCode { get; }

    public GameException(int statusCode, string message) : base(message)
    {
        StatusCode = statusCode;
    }
}
