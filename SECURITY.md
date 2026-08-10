# Security Policy

## Responsible Usage
The OSIRIS Project provides powerful Open Source Intelligence (OSINT) and cybersecurity monitoring tools designed to visualize and analyze global threat landscapes. 

**By using this software, you agree to the following:**
1. **Defensive Use Only:** The tools, scripts, and intelligence capabilities provided in this repository must be used strictly for defensive, educational, and authorized monitoring purposes.
2. **Authorized Targets:** Do not use OSIRIS to scan, probe, or interact with infrastructure, networks, or systems that you do not own or have explicit authorization to monitor.
3. **Compliance with Laws:** You are responsible for ensuring that your use of OSIRIS complies with all applicable local, state, national, and international laws and regulations.
4. **No Malicious Intent:** Any use of OSIRIS for malicious activities, offensive cyber operations, or unauthorized data harvesting is strictly prohibited.

The creators and contributors of OSIRIS are not responsible for any misuse or damage caused by this software. Use it responsibly and ethically.

## RF / SIGINT Fusion (Defensive COP)

Polybolos fuses **detection metadata** from open sources (e.g. ADS-B GPS-jamming heuristics) and authenticated closed ingest (`/api/sdk/ingest`) into a Common Operating Picture.

**Allowed:** geolocated RF detections, DF bearings, emitter class, frequency/bandwidth summaries, association links to tracks/CCTV, and classification-gated INTEL products.

**Not allowed in this repository:** raw IQ capture, demodulators, communications intercept content, or offensive collection tooling. Closed partners must keep waveforms off-box. Deployments MUST set `SDK_MAX_CLASSIFICATION` appropriately; the public MapLibre path never renders entities above FOUO.

## Reporting a Vulnerability

We take the security of our project seriously. If you discover a security vulnerability within the OSIRIS codebase itself, please do not disclose it publicly.

**To report a vulnerability:**
1. Please open an issue in the GitHub repository and label it appropriately, or contact the repository maintainers directly if a private channel is available.
2. Provide a detailed description of the vulnerability, including steps to reproduce it and the potential impact.
3. Our team will acknowledge the receipt of your report and provide an estimated timeline for resolution.

We appreciate your efforts in keeping OSIRIS secure for everyone!
