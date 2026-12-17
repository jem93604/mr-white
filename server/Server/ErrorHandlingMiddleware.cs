// Catches GameException from any endpoint and writes the JSON error shape.
// Anything else is left alone and reaches the global 500 handler in Program.cs.

namespace MrWhite.Server;

public class GameExceptionMiddleware
{
    private readonly RequestDelegate _next;

    public GameExceptionMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await _next(context);
        }
        catch (GameException exception)
        {
            // If the response has already started we cannot change it, so rethrow.
            if (context.Response.HasStarted)
            {
                throw;
            }

            context.Response.Clear();
            context.Response.StatusCode = exception.StatusCode;
            context.Response.ContentType = "application/json";
            await context.Response.WriteAsJsonAsync(new ErrorResponse { Error = exception.Message });
        }
    }
}
