# Roadmap

What CYPHER-Risk does not do yet, in the order we expect to look at it. No dates: this is a small open-source project. To help or to change the order, open an issue.

## To confirm in real conditions

These parts are built and tested against simulated servers. Reports from real ones are the most useful contribution today.

- Sign-in with real SAML providers, and the Kubernetes chart on a real cluster.
- Asset platforms (GLPI, ServiceNow, BMC Helix…) and log servers (Wazuh, Splunk, Elastic…).
- Screen readers and touch screens.

## Next

- More compliance frameworks as [library packs](docs/libraries.md): SOC 2, PCI DSS, NIS 2, DORA, ISO/IEC 42001.
- Dependencies between risks: one risk that makes another more likely.
- Audits: plan, findings and corrective actions linked to controls.
- Suppliers: a register of information in the DORA format.
- Automatic provisioning of accounts (SCIM).

## Later

- More languages. [docs/i18n.md](docs/i18n.md) explains how to add one.
- A second database engine, for several copies of the server at once.

## Not planned

- A paid edition, telemetry, or features that need a cloud service.
- Third-party packages at run time.
