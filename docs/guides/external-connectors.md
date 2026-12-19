# Publish from an external connector

The host accepts observations from a local connector that implements the [Connector v1 contract](../reference/connector/connector-v1.md). Start the host from the repository root in a private terminal and grant access to an external connector.

```powershell
dotnet run --project src/CodeOrganism.Host -c Release -- --allow-external-connector
```

Open the printed loopback URL. Pass the printed credential as an `Authorization: Bearer` header from your connector, or paste it into the masked prompt in the [PowerShell example](../../samples/Connector.Example/README.md). Stopping the host revokes its generated credential. For automation, set `CODEORGANISM_PRODUCER_TOKEN` to the same randomly generated secret in the host and connector processes.

The [C# SDK example](../../samples/Connector.DotNet.Example/README.md) publishes a synthetic CPU reading. The [Node.js connector](../../samples/Connector.Node/README.md) profiles a local script with V8 and publishes sampled CPU activity and stacks.

See the [data model](../reference/data-model.md) for validation rules and measurement semantics.
