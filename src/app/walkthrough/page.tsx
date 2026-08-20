'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Radio, Camera, Network, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';

/**
 * Walkthrough UI — how to add RF sensor metadata and surveillance (SVL) data
 * into the Polybolos COP via /api/sdk/ingest.
 */

type IngestResponse = {
  accepted?: number;
  rejected?: number;
  associationsCreated?: number;
  errors?: string[];
  timestamp?: string;
};

const DEFAULT_KEY = 'walkthrough-demo-key';

export default function RfWalkthroughPage() {
  const [apiKey, setApiKey] = useState(DEFAULT_KEY);
  const [source, setSource] = useState('rf-lab');
  const [sensorId, setSensorId] = useState('RF-SVL-001');
  const [name, setName] = useState('Baltic DF Contact');
  const [lat, setLat] = useState('54.52');
  const [lng, setLng] = useState('18.55');
  const [centerMhz, setCenterMhz] = useState('1575.42');
  const [bandwidthKhz, setBandwidthKhz] = useState('2000');
  const [emitterClass, setEmitterClass] = useState('jammer');
  const [bearing, setBearing] = useState('142');
  const [dfQuality, setDfQuality] = useState('0.75');
  const [classification, setClassification] = useState('UNCLASSIFIED');
  const [threat, setThreat] = useState('HIGH');

  const [svlSensorId, setSvlSensorId] = useState('CCTV-GDN-12');
  const [svlName, setSvlName] = useState('Gdynia Harbor Cam');
  const [svlLat, setSvlLat] = useState('54.518');
  const [svlLng, setSvlLng] = useState('18.548');
  const [includeSvl, setIncludeSvl] = useState(true);

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cop, setCop] = useState<{ entityCount: number; associationCount: number; entities: any[] } | null>(null);

  const payload = useMemo(() => {
    const centerHz = Math.round(parseFloat(centerMhz) * 1e6);
    const entities: any[] = [
      {
        id: sensorId,
        name,
        domain: 'EW',
        entityType: 'SIGNAL',
        position: { lat: parseFloat(lat), lng: parseFloat(lng) },
        threat,
        classification,
        confidence: 0.85,
        properties: {
          rf: {
            centerHz,
            bandwidthHz: Math.round(parseFloat(bandwidthKhz) * 1e3),
            modulation: 'unknown',
            emitterClass,
            bearingDeg: parseFloat(bearing),
            dfQuality: parseFloat(dfQuality),
          },
          linkedTrackId: includeSvl ? svlSensorId : undefined,
          svl: includeSvl
            ? { sensorId: svlSensorId, name: svlName, kind: 'cctv' }
            : undefined,
        },
      },
    ];

    if (includeSvl) {
      entities.push({
        id: svlSensorId,
        name: svlName,
        domain: 'LAND',
        entityType: 'SENSOR',
        position: { lat: parseFloat(svlLat), lng: parseFloat(svlLng) },
        threat: 'NONE',
        classification: 'UNCLASSIFIED',
        confidence: 1,
        properties: {
          svl: true,
          kind: 'cctv',
          linkedSignalId: sensorId,
        },
      });
    }

    return { source, apiKey, entities };
  }, [
    apiKey, source, sensorId, name, lat, lng, centerMhz, bandwidthKhz,
    emitterClass, bearing, dfQuality, classification, threat,
    includeSvl, svlSensorId, svlName, svlLat, svlLng,
  ]);

  const refreshCop = useCallback(async () => {
    try {
      const res = await fetch('/api/sdk/entities');
      if (!res.ok) return;
      const data = await res.json();
      setCop({
        entityCount: data.entityCount || 0,
        associationCount: data.associationCount || 0,
        entities: data.entities || [],
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    refreshCop();
    const t = setInterval(refreshCop, 4000);
    return () => clearInterval(t);
  }, [refreshCop]);

  async function applyIngest(body: unknown) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/sdk/ingest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError((data.errors || []).join('; ') || `HTTP ${res.status}`);
        setResult(data);
        return;
      }
      setResult(data);
      const snapRes = await fetch('/api/sdk/entities');
      if (snapRes.ok) {
        const snap = await snapRes.json();
        setCop({
          entityCount: snap.entityCount || 0,
          associationCount: snap.associationCount || 0,
          entities: snap.entities || [],
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    await applyIngest(payload);
  }

  async function loadBalticDemo() {
    setSensorId('RF-SVL-001');
    setName('Baltic DF Contact');
    setLat('54.52');
    setLng('18.55');
    setCenterMhz('1575.42');
    setEmitterClass('jammer');
    setIncludeSvl(true);
    setSvlSensorId('CCTV-GDN-12');
    setSvlName('Gdynia Harbor Cam');
    setSvlLat('54.518');
    setSvlLng('18.548');
    await applyIngest({
      source: 'rf-lab',
      apiKey,
      entities: [
        {
          id: 'RF-SVL-001',
          name: 'Baltic DF Contact',
          domain: 'EW',
          entityType: 'SIGNAL',
          position: { lat: 54.52, lng: 18.55 },
          threat: 'HIGH',
          classification: 'UNCLASSIFIED',
          confidence: 0.85,
          properties: {
            rf: {
              centerHz: 1_575_420_000,
              bandwidthHz: 2_000_000,
              modulation: 'unknown',
              emitterClass: 'jammer',
              bearingDeg: 142,
              dfQuality: 0.75,
            },
            svl: { sensorId: 'CCTV-GDN-12', name: 'Gdynia Harbor Cam', kind: 'cctv' },
          },
        },
        {
          id: 'CCTV-GDN-12',
          name: 'Gdynia Harbor Cam',
          domain: 'LAND',
          entityType: 'SENSOR',
          position: { lat: 54.518, lng: 18.548 },
          threat: 'NONE',
          classification: 'UNCLASSIFIED',
          confidence: 1,
          properties: { svl: true, kind: 'cctv', linkedSignalId: 'RF-SVL-001' },
        },
      ],
    });
  }

  const signals = (cop?.entities || []).filter((e) => e.entityType === 'SIGNAL' || e.domain === 'EW');
  const sensors = (cop?.entities || []).filter((e) => e.entityType === 'SENSOR');

  return (
    <div
      className="min-h-screen text-[var(--text-primary,#E8E6E3)]"
      style={{
        background:
          'radial-gradient(ellipse at 20% 0%, #1a1028 0%, #07070c 45%, #050508 100%)',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      }}
    >
      <header className="border-b border-white/10 px-6 py-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[10px] tracking-[0.35em] text-[#D4AF37] uppercase mb-1">OSIRIS · Polybolos</div>
          <h1 className="text-xl tracking-wide">RF Sensor &amp; Surveillance (SVL) Walkthrough</h1>
          <p className="text-sm text-white/50 mt-1 max-w-2xl">
            Push RF detection metadata and linked surveillance sensors into the Common Operating Picture.
            Detection metadata only — no raw IQ / COMINT.
          </p>
        </div>
        <Link
          href="/?layers=ew_rf,sdk_ew,gps_jamming,cctv,military&lat=54.52&lng=18.55&zoom=9"
          className="inline-flex items-center gap-2 rounded-lg border border-[#D500F9]/40 bg-[#D500F9]/10 px-4 py-2 text-sm text-[#F3E5F5] hover:bg-[#D500F9]/20"
        >
          Open COP map <ArrowRight className="w-4 h-4" />
        </Link>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8 grid lg:grid-cols-2 gap-8">
        <section className="space-y-6">
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
            <h2 className="flex items-center gap-2 text-sm tracking-widest uppercase text-[#EA80FC] mb-4">
              <Radio className="w-4 h-4" /> 1 · RF sensor metadata
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="col-span-2">
                <span className="text-white/40">API key (SDK_INGEST_KEY)</span>
                <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Source</span>
                <input value={source} onChange={(e) => setSource(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Detection ID</span>
                <input value={sensorId} onChange={(e) => setSensorId(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label className="col-span-2">
                <span className="text-white/40">Name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Lat</span>
                <input value={lat} onChange={(e) => setLat(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Lng</span>
                <input value={lng} onChange={(e) => setLng(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Center (MHz)</span>
                <input value={centerMhz} onChange={(e) => setCenterMhz(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Bandwidth (kHz)</span>
                <input value={bandwidthKhz} onChange={(e) => setBandwidthKhz(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Emitter class</span>
                <select value={emitterClass} onChange={(e) => setEmitterClass(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2">
                  <option value="jammer">jammer</option>
                  <option value="radar">radar</option>
                  <option value="comms">comms</option>
                  <option value="ais">ais</option>
                  <option value="adsb">adsb</option>
                  <option value="unknown">unknown</option>
                </select>
              </label>
              <label>
                <span className="text-white/40">DF bearing (°)</span>
                <input value={bearing} onChange={(e) => setBearing(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">DF quality (0–1)</span>
                <input value={dfQuality} onChange={(e) => setDfQuality(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2" />
              </label>
              <label>
                <span className="text-white/40">Threat</span>
                <select value={threat} onChange={(e) => setThreat(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2">
                  <option>ELEVATED</option>
                  <option>HIGH</option>
                  <option>CRITICAL</option>
                  <option>LOW</option>
                </select>
              </label>
              <label>
                <span className="text-white/40">Classification</span>
                <select value={classification} onChange={(e) => setClassification(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2">
                  <option>UNCLASSIFIED</option>
                  <option>FOUO</option>
                </select>
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="flex items-center gap-2 text-sm tracking-widest uppercase text-[#69F0AE]">
                <Camera className="w-4 h-4" /> 2 · Surveillance (SVL) metadata
              </h2>
              <label className="flex items-center gap-2 text-xs text-white/60">
                <input type="checkbox" checked={includeSvl} onChange={(e) => setIncludeSvl(e.target.checked)} />
                Include SVL sensor
              </label>
            </div>
            <p className="text-[11px] text-white/40 mb-3">
              SVL = surveillance layer metadata (CCTV / collector). Co-located with the RF detection so L1 association can fuse signal↔sensor.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>
                <span className="text-white/40">SVL sensor ID</span>
                <input disabled={!includeSvl} value={svlSensorId} onChange={(e) => setSvlSensorId(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2 disabled:opacity-40" />
              </label>
              <label>
                <span className="text-white/40">Name</span>
                <input disabled={!includeSvl} value={svlName} onChange={(e) => setSvlName(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2 disabled:opacity-40" />
              </label>
              <label>
                <span className="text-white/40">Lat</span>
                <input disabled={!includeSvl} value={svlLat} onChange={(e) => setSvlLat(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2 disabled:opacity-40" />
              </label>
              <label>
                <span className="text-white/40">Lng</span>
                <input disabled={!includeSvl} value={svlLng} onChange={(e) => setSvlLng(e.target.value)} className="mt-1 w-full rounded bg-black/40 border border-white/10 px-3 py-2 disabled:opacity-40" />
              </label>
            </div>
          </div>

          <div className="flex gap-3 sticky bottom-4 z-10">
            <button
              type="button"
              id="rf-load-demo"
              onClick={loadBalticDemo}
              disabled={busy}
              className="flex-1 rounded-lg border border-[#D4AF37]/50 bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 disabled:opacity-50 text-[#D4AF37] font-semibold tracking-wide py-3 text-sm"
            >
              Load Baltic RF+SVL demo
            </button>
            <button
              type="button"
              id="rf-ingest-submit"
              onClick={submit}
              disabled={busy}
              className="flex-[1.4] rounded-lg bg-[#D500F9] hover:bg-[#E040FB] disabled:opacity-50 text-black font-semibold tracking-wide py-3 text-sm shadow-lg shadow-[#D500F9]/30"
            >
              {busy ? 'Ingesting…' : '3 · Ingest RF + SVL'}
            </button>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {result && !error && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                Accepted {result.accepted}, rejected {result.rejected}, associations {result.associationsCreated ?? 0}
              </span>
            </div>
          )}
        </section>

        <section className="space-y-6">
          <div className="rounded-xl border border-white/10 bg-black/30 p-5">
            <h2 className="flex items-center gap-2 text-sm tracking-widest uppercase text-[#80DEEA] mb-3">
              <Network className="w-4 h-4" /> Request payload
            </h2>
            <pre className="text-[10px] leading-relaxed overflow-auto max-h-[280px] text-cyan-100/80 whitespace-pre-wrap">
              {JSON.stringify(payload, null, 2)}
            </pre>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/30 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm tracking-widest uppercase text-[#D4AF37]">Live COP snapshot</h2>
              <span className="text-[10px] text-white/40">
                {cop?.entityCount ?? 0} entities · {cop?.associationCount ?? 0} links
              </span>
            </div>

            <div className="mb-4 rounded-lg border border-white/10 overflow-hidden bg-[#0a0a12]">
              <svg viewBox="0 0 400 180" className="w-full h-auto block">
                <defs>
                  <radialGradient id="glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#D500F9" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#D500F9" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <rect width="400" height="180" fill="#07070c" />
                <text x="12" y="18" fill="#D4AF37" fontSize="9" letterSpacing="2">COP · BALTIC AOR</text>
                {[40, 80, 120, 160].map((y) => (
                  <line key={`h${y}`} x1="0" y1={y} x2="400" y2={y} stroke="#ffffff10" />
                ))}
                {[80, 160, 240, 320].map((x) => (
                  <line key={`v${x}`} x1={x} y1="0" x2={x} y2="180" stroke="#ffffff10" />
                ))}
                {(() => {
                  const project = (la: number, ln: number) => {
                    const x = ((ln - 18.4) / 0.3) * 400;
                    const y = ((54.6 - la) / 0.2) * 180;
                    return { x: Math.max(8, Math.min(392, x)), y: Math.max(20, Math.min(172, y)) };
                  };
                  const pts = [...signals, ...sensors].filter((e) => e.position?.lat && e.position?.lng);
                  if (!pts.length) {
                    return (
                      <text x="200" y="95" textAnchor="middle" fill="#ffffff40" fontSize="10">
                        Ingest to plot RF + SVL
                      </text>
                    );
                  }
                  return pts.map((e) => {
                    const { x, y } = project(e.position.lat, e.position.lng);
                    const isSig = e.entityType === 'SIGNAL' || e.domain === 'EW';
                    return (
                      <g key={e.id}>
                        {isSig && <circle cx={x} cy={y} r="18" fill="url(#glow)" />}
                        <circle
                          cx={x}
                          cy={y}
                          r={isSig ? 6 : 5}
                          fill={isSig ? '#D500F9' : '#69F0AE'}
                          stroke="#fff"
                          strokeWidth="1"
                        />
                        <text x={x + 10} y={y + 3} fill="#ffffffaa" fontSize="8">
                          {isSig ? 'RF' : 'SVL'}
                        </text>
                      </g>
                    );
                  });
                })()}
              </svg>
            </div>

            <div className="space-y-2 max-h-[200px] overflow-auto text-xs">
              {signals.length === 0 && sensors.length === 0 && (
                <p className="text-white/40">No ingested entities yet — submit the form.</p>
              )}
              {signals.map((e) => (
                <div key={e.id} className="rounded border border-[#D500F9]/30 bg-[#D500F9]/5 px-3 py-2">
                  <div className="text-[#EA80FC]">{e.name}</div>
                  <div className="text-white/40 mt-0.5">
                    SIGNAL · {e.classification} · {e.threat} · {(e.properties?.rf?.centerHz / 1e6)?.toFixed?.(2)} MHz
                  </div>
                </div>
              ))}
              {sensors.map((e) => (
                <div key={e.id} className="rounded border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                  <div className="text-emerald-300">{e.name}</div>
                  <div className="text-white/40 mt-0.5">SENSOR (SVL) · {e.id}</div>
                </div>
              ))}
            </div>
          </div>

          <ol className="text-[11px] text-white/45 space-y-2 list-decimal list-inside leading-relaxed">
            <li>Set <code className="text-white/70">SDK_INGEST_KEY</code> to match the API key above.</li>
            <li>Fill RF detection metadata (freq, DF, emitter class) — never raw IQ.</li>
            <li>Optionally attach SVL surveillance sensor coords for signal↔CCTV fusion.</li>
            <li>Ingest, then open the map and enable <strong className="text-white/70">EW / RF Signals</strong> + <strong className="text-white/70">EW Fusion Links</strong>.</li>
          </ol>
        </section>
      </main>
    </div>
  );
}
