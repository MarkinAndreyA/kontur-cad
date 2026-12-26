# Kontur for KOMPAS-3D

[Русский](../README.md) · [Download the release candidate](https://github.com/Vzdornik/kontur-cad/releases/tag/v1.0.0-rc.2) · [MIT](../LICENSE)

Kontur is a JavaScript library for engineers and AI agents working with KOMPAS-3D through [KompasMCP](https://github.com/SergeySklyarov/Kompas3D-MCP). It builds editable parts and assemblies, changes dimensions, checks mates and verifies exported STEP geometry independently with Python and CadQuery.

![Cross-sections of the linear guide assembly at different positions](linear-guide.png)

## Try it

Extract the release ZIP to a short local path. From the repository root, run `node --test tests/kit.test.mjs` with Node.js 24. These seven tests cover integrity, the API surface, a mock server and the example specification. They do not require CAD.

For the full installation, use Windows x64, KOMPAS-3D v24 Home with COM API5 registered, .NET Runtime 10, Node.js 24 x64 and Python 3.12 x64 with pip and venv. Install them separately. Run in PowerShell with a fresh project directory.

~~~powershell
.\kit\install.ps1 -Download -DownloadMcp
.\kit\doctor.ps1
node .\kit\new-project.mjs ..\kontur-demo
Set-Location ..\kontur-demo
node check.mjs
~~~

The installer downloads [KompasMCP 0.24.0](https://github.com/SergeySklyarov/Kompas3D-MCP/releases/tag/v0.24.0) and its manifest, checks both SHA-256 hashes and configures a private server in `kit/.mcp-0.24.0`. No global MCP registration is required. Look for `localMcp: true`, 149 schemas and 7 assemblies in the diagnostics. Keep the installation in place. The server stores test documents and logs in that directory.

The installer creates a virtual environment and checks pinned package hashes. Omit `-Download` if you have the full pip cache. The check creates a STEP plate with two through holes and rejects an expected hole position that is off by 1 mm. This does not start CAD.

Save your work and close KOMPAS before running `node live.mjs --live` in the new project. The [example](../kit/consumer/live.mjs) creates new documents, changes a pin diameter from 20 to 24 mm and back, and checks six pairs at each of seven positions. The two intentional collisions must be detected and excluded from `result/accepted.zip`. Use a new project for each run.

This candidate has been tested on one PC with single-body parts and assemblies without subassemblies. Sampled positions cannot rule out collisions between steps. Keep the contents of `kit/` byte-identical for verification. [Report an issue](https://github.com/Vzdornik/kontur-cad/issues/new/choose) with sanitized reproduction steps. Please keep private models, credentials and local paths out of reports.
