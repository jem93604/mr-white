// Configuration for optional Supabase persistence.
// Supports both ASP.NET Core nested config (`Supabase:Url`) and flat env vars (`SUPABASE_URL`).

namespace MrWhite.Server;

public class SupabaseOptions
{
    public bool Enabled { get; set; } = true;
    public string Url { get; set; } = string.Empty;
    public string ServiceRoleKey { get; set; } = string.Empty;
    public string AnonKey { get; set; } = string.Empty;
    public int RequestTimeoutSeconds { get; set; } = 10;

    public string NormalizedUrl
    {
        get { return Url.Trim().TrimEnd('/'); }
    }

    public bool IsConfigured
    {
        get
        {
            return Enabled
                && !string.IsNullOrWhiteSpace(NormalizedUrl)
                && !string.IsNullOrWhiteSpace(ServiceRoleKey);
        }
    }

    // Key used for GoTrue public auth endpoints (/auth/v1/signup, /auth/v1/token).
    // Falls back to ServiceRoleKey when AnonKey is not separately configured.
    public string AuthApiKey
    {
        get
        {
            if (!string.IsNullOrWhiteSpace(AnonKey))
            {
                return AnonKey.Trim();
            }
            return ServiceRoleKey.Trim();
        }
    }

    public static SupabaseOptions LoadFrom(IConfiguration configuration)
    {
        SupabaseOptions options = new SupabaseOptions();
        configuration.GetSection("Supabase").Bind(options);

        string? envUrl = Environment.GetEnvironmentVariable("SUPABASE_URL");
        if (!string.IsNullOrWhiteSpace(envUrl))
        {
            options.Url = envUrl.Trim();
        }

        string? envServiceRole = Environment.GetEnvironmentVariable("SUPABASE_SERVICE_ROLE_KEY");
        if (!string.IsNullOrWhiteSpace(envServiceRole))
        {
            options.ServiceRoleKey = envServiceRole.Trim();
        }

        string? envAnon = Environment.GetEnvironmentVariable("SUPABASE_ANON_KEY");
        if (!string.IsNullOrWhiteSpace(envAnon))
        {
            options.AnonKey = envAnon.Trim();
        }

        string? envEnabled = Environment.GetEnvironmentVariable("SUPABASE_ENABLED");
        if (!string.IsNullOrWhiteSpace(envEnabled) && bool.TryParse(envEnabled, out bool parsedEnabled))
        {
            options.Enabled = parsedEnabled;
        }

        if (options.RequestTimeoutSeconds < 2)
        {
            options.RequestTimeoutSeconds = 2;
        }

        return options;
    }
}
