# C# connector example

Reference [CodeOrganism.Protocol](../../src/CodeOrganism.Protocol/) to use the C# connector client. Build the solution in Release and start the host as described in the [external connector guide](../../docs/guides/external-connectors.md). Set `CODEORGANISM_PRODUCER_TOKEN` in the sample's shell to the host's producer credential.

```powershell
dotnet run --project samples/Connector.DotNet.Example -c Release -- http://127.0.0.1:<port>
```

The sample discovers the supported versions, registers a CPU-only source, publishes one 250 ms sample in a one-second interval, and ends the session. The map shows 250 estimated ms/s. Other metrics remain unavailable. Both processes use loopback.

Use the limits returned at registration. Retry the same sequence and payload for ambiguous results. The client retries throttling and transient host errors within a bounded budget and marks gaps on later publications. [Connector v1 contract](../../docs/reference/connector/connector-v1.md)
