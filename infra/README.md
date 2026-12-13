# Azure infrastructure

Shared Azure resources, including the org Key Vault
`ssd-global-kv-prod-ae` in `rg-ssd-global`, now live in
[`singleton-sd/infra`](https://github.com/singleton-sd/infra) at
[`azure/global-kv/global.bicep`](https://github.com/singleton-sd/infra/blob/main/azure/global-kv/global.bicep)
([SSD-616](https://app.clickup.com/90161394355/t/14ymjnw8wfq)).

This marketing repo must not recreate `infra/global.bicep`.
