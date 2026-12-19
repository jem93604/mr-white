FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Copy project files first for better layer caching during restore.
COPY GameCore/MrWhite.GameCore.csproj GameCore/
COPY Server/MrWhite.Server.csproj Server/
RUN dotnet restore Server/MrWhite.Server.csproj

# Copy source and publish the server (GameCore's words.json is embedded).
COPY GameCore/ GameCore/
COPY Server/ Server/
RUN dotnet publish Server/MrWhite.Server.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app/publish .

ENV ASPNETCORE_ENVIRONMENT=Production
ENV PORT=8080
EXPOSE 8080

# Honor Render's injected PORT environment variable while defaulting to 8080.
CMD ["sh", "-c", "ASPNETCORE_URLS=http://0.0.0.0:${PORT:-8080} exec dotnet MrWhite.Server.dll"]
