// Configuration for direct local PostgreSQL persistence (used in Development
// when Supabase HTTP credentials are not configured).

namespace MrWhite.Server;

public class PostgresOptions
{
    public bool Enabled { get; set; }
    public string ConnectionString { get; set; } = string.Empty;

    public bool IsConfigured
    {
        get { return Enabled && !string.IsNullOrWhiteSpace(ConnectionString); }
    }

    public static PostgresOptions LoadFrom(IConfiguration configuration)
    {
        PostgresOptions options = new PostgresOptions();
        IConfigurationSection section = configuration.GetSection("Postgres");
        if (section.Exists())
        {
            section.Bind(options);
        }

        string? envConn = Environment.GetEnvironmentVariable("POSTGRES_CONNECTION_STRING")
            ?? Environment.GetEnvironmentVariable("DATABASE_URL");
        if (!string.IsNullOrWhiteSpace(envConn))
        {
            options.ConnectionString = envConn.Trim();
            if (!section.Exists())
            {
                options.Enabled = true;
            }
        }

        string? envEnabled = Environment.GetEnvironmentVariable("POSTGRES_ENABLED");
        if (!string.IsNullOrWhiteSpace(envEnabled) && bool.TryParse(envEnabled, out bool enabled))
        {
            options.Enabled = enabled;
        }

        return options;
    }
}
