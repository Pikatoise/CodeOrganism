ARG DOTNET_RUNTIME_IMAGE=mcr.microsoft.com/dotnet/aspnet:10.0

FROM node:24-bookworm-slim AS web
WORKDIR /src/web
COPY src/web/package.json src/web/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src/web/index.html src/web/tsconfig.json src/web/vite.config.ts ./
COPY src/web/src ./src
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/CodeOrganism.CallProbes src/CodeOrganism.CallProbes/
COPY src/CodeOrganism.Connector.DotNet src/CodeOrganism.Connector.DotNet/
COPY src/CodeOrganism.Host src/CodeOrganism.Host/
COPY src/CodeOrganism.Protocol src/CodeOrganism.Protocol/
RUN dotnet publish src/CodeOrganism.Host -c Release --no-self-contained -o /out/host \
    && dotnet publish src/CodeOrganism.Connector.DotNet -c Release --no-self-contained -o /out/connector

FROM ${DOTNET_RUNTIME_IMAGE}
WORKDIR /app
COPY --from=build /out/host ./
COPY --from=build /out/connector ./connector
COPY --from=web /src/web/dist ./wwwroot
COPY LICENSE THIRD-PARTY-NOTICES.md ./
COPY licenses/protobuf-es.txt ./licenses/
ENV CODEORGANISM_CONTAINER_PORT=4100
EXPOSE 4100
USER $APP_UID
ENTRYPOINT ["dotnet", "CodeOrganism.Host.dll"]
