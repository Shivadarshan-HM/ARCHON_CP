import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Terminal,
  GitBranch,
  Github,
  Cpu,
  FileCode,
  Network,
  Database,
  Sparkles,
  Check,
  Copy,
  Download,
  RefreshCw,
  Search,
  Sun,
  Moon,
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  Layers,
  ShieldCheck,
  Sliders,
  BookOpen,
  Braces,
  LayoutDashboard,
  Plus,
  Compass,
  Maximize2,
  X,
  Wand2,
  CheckCircle2,
  Folder,
  Code2,
  Activity,
  Zap,
  Boxes,
  Route,
  Monitor,
  Server,
  Cloud,
  Link2,
  ArrowRight,
  ChevronDown,
  FileText,
  Lock,
  MoreHorizontal,
  Settings,
  Puzzle,
} from 'lucide-react';
import { useLandingMotion } from './hooks/useLandingMotion';

// ============================================================================
// 3D CONVERGING FIBER-OPTIC AST CONDUIT CANVAS (Reference 2 "Emberline" Style)
// ============================================================================
function AstFiberConduitCanvas({ isDark, isAnalyzing }) {
  const canvasRef = useRef(null);
  const mouseRef = useRef({ x: 0, y: 0, targetX: 0, targetY: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animId;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = (canvas.width = canvas.parentElement?.clientWidth || window.innerWidth);
    let height = (canvas.height = canvas.parentElement?.clientHeight || 720);
    const isMobileViewport = width < 768;

    const handleResize = () => {
      if (!canvas.parentElement) return;
      width = canvas.width = canvas.parentElement.clientWidth;
      height = canvas.height = canvas.parentElement.clientHeight;
    };
    window.addEventListener('resize', handleResize);

    const handleMouseMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      mouseRef.current.targetX = ((e.clientX - rect.left) / (width || 1) - 0.5) * 2;
      mouseRef.current.targetY = ((e.clientY - rect.top) / (height || 1) - 0.5) * 2;
    };
    window.addEventListener('mousemove', handleMouseMove);

    // Optimize strand/particle counts for 60 FPS across desktop and mobile
    const strandCount = isMobileViewport ? 56 : 110;
    const strands = Array.from({ length: strandCount }, (_, i) => {
      const angle = (i / strandCount) * Math.PI * 2;
      const spreadRadius = 190 + (i % 7) * 58;
      return {
        angle,
        spreadRadius,
        pulsePos: Math.random(),
        pulseSpeed: 0.0028 + Math.random() * 0.0042,
        thickness: 0.65 + (i % 4) * 0.35,
        alpha: 0.14 + (i % 5) * 0.07
      };
    });

    // Ambient syntax star particles
    const starCount = isMobileViewport ? 40 : 80;
    const stars = Array.from({ length: starCount }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.6 + Math.random() * 1.3,
      twinkle: Math.random() * Math.PI * 2
    }));

    let clock = 0;
    let previousTime = performance.now();
    const mountTime = performance.now();
    const render = (time = performance.now()) => {
      const frameScale = Math.min(2, Math.max(0.5, (time - previousTime) / 16.67));
      previousTime = time;
      clock += (isAnalyzing ? 0.045 : 0.014) * frameScale;
      mouseRef.current.x += (mouseRef.current.targetX - mouseRef.current.x) * 0.06;
      mouseRef.current.y += (mouseRef.current.targetY - mouseRef.current.y) * 0.06;

      // Gentle entrance illumination fade + subtle restrained vertical scroll depth
      const introProgress = reducedMotion ? 1 : Math.min(1, (time - mountTime) / 900);
      const scrollDepthShift = reducedMotion
        ? 0
        : Math.min(22, (window.scrollY || 0) * 0.045);

      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.globalAlpha = introProgress;

      const cx = width * (width > 960 ? 0.54 : 0.5) + mouseRef.current.x * 36;
      const cy = height * 0.44 + mouseRef.current.y * 18 - scrollDepthShift;

      // Ambient radial core glow
      const coreGrad = ctx.createRadialGradient(
        cx,
        cy,
        4,
        cx,
        cy,
        Math.max(100, Math.min(width, height) * 0.48)
      );
      if (isDark) {
        coreGrad.addColorStop(0, isAnalyzing ? 'rgba(212, 230, 128, 0.42)' : 'rgba(163, 184, 92, 0.28)');
        coreGrad.addColorStop(0.35, 'rgba(163, 184, 92, 0.08)');
        coreGrad.addColorStop(1, 'rgba(11, 15, 16, 0)');
      } else {
        coreGrad.addColorStop(0, isAnalyzing ? 'rgba(113, 133, 59, 0.32)' : 'rgba(113, 133, 59, 0.18)');
        coreGrad.addColorStop(0.4, 'rgba(113, 133, 59, 0.05)');
        coreGrad.addColorStop(1, 'rgba(245, 246, 241, 0)');
      }
      ctx.fillStyle = coreGrad;
      ctx.fillRect(0, 0, width, height);

      // Syntax dust field
      stars.forEach((s) => {
        const a = 0.2 + 0.25 * Math.sin(clock * 2 + s.twinkle);
        ctx.fillStyle = isDark ? `rgba(212, 230, 128, ${a})` : `rgba(113, 133, 59, ${a})`;
        ctx.beginPath();
        ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Render 3D converging fiber strands
      const speedMult = isAnalyzing ? 3.8 : 1;
      strands.forEach((st, idx) => {
        const rotAngle = st.angle + clock * 0.22 + mouseRef.current.x * 0.35;
        const cosA = Math.cos(rotAngle);
        const sinA = Math.sin(rotAngle);

        const bx = cx + cosA * st.spreadRadius * 1.45;
        const by = height + 20;

        const wx = cx + cosA * (18 + (idx % 6) * 4.5);
        const wy = cy + sinA * 12;

        const tx = cx + cosA * st.spreadRadius * 1.15;
        const ty = -20;

        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.bezierCurveTo(
          cx + cosA * st.spreadRadius * 0.45,
          height * 0.76,
          wx,
          wy + 80,
          wx,
          wy
        );
        ctx.bezierCurveTo(
          wx,
          wy - 80,
          cx + cosA * st.spreadRadius * 0.38,
          height * 0.18,
          tx,
          ty
        );

        ctx.strokeStyle = isDark
          ? `rgba(163, 184, 92, ${st.alpha * (isAnalyzing ? 1.55 : 1)})`
          : `rgba(113, 133, 59, ${st.alpha * 1.15})`;
        ctx.lineWidth = st.thickness;
        ctx.stroke();

        // Upward streaming AST light packets along each fiber
        st.pulsePos = (st.pulsePos + st.pulseSpeed * speedMult * frameScale) % 1;
        const t = st.pulsePos;
        let px, py;
        if (t < 0.5) {
          const u = t * 2;
          const inv = 1 - u;
          px =
            inv * inv * inv * bx +
            3 * inv * inv * u * (cx + cosA * st.spreadRadius * 0.45) +
            3 * inv * u * u * wx +
            u * u * u * wx;
          py =
            inv * inv * inv * by +
            3 * inv * inv * u * (height * 0.76) +
            3 * inv * u * u * (wy + 80) +
            u * u * u * wy;
        } else {
          const u = (t - 0.5) * 2;
          const inv = 1 - u;
          px =
            inv * inv * inv * wx +
            3 * inv * inv * u * wx +
            3 * inv * u * u * (cx + cosA * st.spreadRadius * 0.38) +
            u * u * u * tx;
          py =
            inv * inv * inv * wy +
            3 * inv * inv * u * (wy - 80) +
            3 * inv * u * u * (height * 0.18) +
            u * u * u * ty;
        }

        const proximityToCore = 1 - Math.abs(t - 0.5) * 1.65;
        const packetRadius = Math.max(1.1, 2.7 * proximityToCore);
        ctx.beginPath();
        ctx.arc(px, py, packetRadius, 0, Math.PI * 2);
        ctx.fillStyle = isDark
          ? proximityToCore > 0.65
            ? '#F3F8D8'
            : '#D4E680'
          : '#5C6F2B';
        ctx.fill();
      });

      // Central vertical high-intensity core column
      const columnGrad = ctx.createLinearGradient(cx, 0, cx, height);
      columnGrad.addColorStop(0, 'rgba(163, 184, 92, 0)');
      columnGrad.addColorStop(0.45, isDark ? 'rgba(212, 230, 128, 0.36)' : 'rgba(113, 133, 59, 0.22)');
      columnGrad.addColorStop(0.55, isDark ? 'rgba(212, 230, 128, 0.36)' : 'rgba(113, 133, 59, 0.22)');
      columnGrad.addColorStop(1, 'rgba(163, 184, 92, 0)');
      ctx.fillStyle = columnGrad;
      ctx.fillRect(cx - 18, 0, 36, height);
      ctx.restore();

      if (!reducedMotion) animId = requestAnimationFrame(render);
    };

    render();
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [isDark, isAnalyzing]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none"
    />
  );
}

// ============================================================================
// PRE-INDEXED REPOSITORY DATASETS & 6 STANDARDIZED ARTIFACTS
// ============================================================================
const ARTIFACT_KEYS = [
  {
    id: 'README.md',
    badge: '01',
    title: 'README.md',
    desc: 'Executive project summary, architecture badge matrix, and quickstart commands.'
  },
  {
    id: 'PROJECT_OVERVIEW.md',
    badge: '02',
    title: 'PROJECT_OVERVIEW.md',
    desc: 'Domain boundaries, module taxonomy, language telemetry, and runtime invariants.'
  },
  {
    id: 'ARCHITECTURE.md',
    badge: '03',
    title: 'ARCHITECTURE.md',
    desc: 'Directed Acyclic Graph (DAG) topology, data-flow pipelines, and layer coupling.'
  },
  {
    id: 'INSTALLATION.md',
    badge: '04',
    title: 'INSTALLATION.md',
    desc: 'Deterministic environment setup, dependency lock verification, and Docker/SQLite bootstrap.'
  },
  {
    id: 'API_DOCUMENTATION.md',
    badge: '05',
    title: 'API_DOCUMENTATION.md',
    desc: 'Typed REST/RPC contracts, request/response schemas, and error status codes.'
  },
  {
    id: 'CODE_EXPLANATION.md',
    badge: '06',
    title: 'CODE_EXPLANATION.md',
    desc: 'AST-grounded walkthroughs of core algorithms, classes, and hot-path execution flows.'
  }
];

const SAMPLE_REPOS = {
  'archon-labs/archon-engine': {
    name: 'archon-labs/archon-engine',
    url: 'https://github.com/archon-labs/archon-engine',
    branch: 'main',
    commit: '8f4d2a1',
    stars: '4.8k',
    loc: '42,180',
    filesCount: 142,
    parseTime: '1.84s',
    languages: [
      { name: 'TypeScript', pct: 68, color: '#A3B85C' },
      { name: 'Rust (Tree-sitter)', pct: 19, color: '#71853B' },
      { name: 'SQL (SQLite)', pct: 8, color: '#526328' },
      { name: 'Shell / Config', pct: 5, color: '#39461B' }
    ],
    tree: [
      {
        name: 'src',
        type: 'dir',
        children: [
          {
            name: 'ingestion',
            type: 'dir',
            children: [
              {
                name: 'GithubArchiveStream.ts',
                type: 'file',
                lines: 412,
                complexity: 'Medium',
                symbols: ['streamTarball()', 'verifyRateLimit()', 'ArchiveChunkReader']
              },
              {
                name: 'RepoManifestResolver.ts',
                type: 'file',
                lines: 285,
                complexity: 'Low',
                symbols: ['resolveLockfile()', 'detectMonorepoWorkspaces()']
              }
            ]
          },
          {
            name: 'ast-parser',
            type: 'dir',
            children: [
              {
                name: 'TreeSitterBridge.ts',
                type: 'file',
                lines: 890,
                complexity: 'High',
                symbols: ['ASTGraphBuilder', 'extractClasses()', 'resolveImports()']
              },
              {
                name: 'DependencyDAG.ts',
                type: 'file',
                lines: 640,
                complexity: 'High',
                symbols: ['computeTopologicalSort()', 'detectCyclesTarjan()', 'CouplingMatrix']
              }
            ]
          },
          {
            name: 'gemini-synthesizer',
            type: 'dir',
            children: [
              {
                name: 'ArtifactOrchestrator.ts',
                type: 'file',
                lines: 530,
                complexity: 'Medium',
                symbols: ['synthesizeSixDocs()', 'groundWithASTCitations()', 'PromptCompiler']
              }
            ]
          },
          {
            name: 'storage',
            type: 'dir',
            children: [
              {
                name: 'SqliteSnapshotStore.ts',
                type: 'file',
                lines: 310,
                complexity: 'Low',
                symbols: ['persistAnalysisSnapshot()', 'queryByCommitSha()']
              }
            ]
          }
        ]
      }
    ],
    nodes: [
      {
        id: 'ingest',
        label: 'GitHub Archive Stream',
        type: 'Entrypoint',
        module: 'src/ingestion/GithubArchiveStream.ts',
        x: 110,
        y: 165,
        metrics: { latency: '210ms', symbols: 18, coupling: '0.12' },
        upstream: [],
        downstream: ['ast', 'manifest'],
        desc: 'Streams repository tarballs over HTTPS into memory buffers without disk clones.'
      },
      {
        id: 'manifest',
        label: 'Manifest & Lock Resolver',
        type: 'Core',
        module: 'src/ingestion/RepoManifestResolver.ts',
        x: 310,
        y: 75,
        metrics: { latency: '95ms', symbols: 14, coupling: '0.15' },
        upstream: ['ingest'],
        downstream: ['dag'],
        desc: 'Extracts dependency graphs from package.json, Cargo.toml, pyproject.toml, and go.mod.'
      },
      {
        id: 'ast',
        label: 'AST Symbol Extractor',
        type: 'Core',
        module: 'src/ast-parser/TreeSitterBridge.ts',
        x: 310,
        y: 245,
        metrics: { latency: '640ms', symbols: 64, coupling: '0.21' },
        upstream: ['ingest'],
        downstream: ['dag'],
        desc: 'Executes parallel Tree-sitter grammars to index classes, functions, and call sites.'
      },
      {
        id: 'dag',
        label: 'Architecture DAG Engine',
        type: 'Core',
        module: 'src/ast-parser/DependencyDAG.ts',
        x: 525,
        y: 165,
        metrics: { latency: '310ms', symbols: 41, coupling: '0.19' },
        upstream: ['manifest', 'ast'],
        downstream: ['gemini', 'sqlite'],
        desc: 'Constructs the Directed Acyclic Graph and computes Robert C. Martin instability metrics.'
      },
      {
        id: 'gemini',
        label: 'AI Synthesizer',
        type: 'Core',
        module: 'src/gemini-synthesizer/ArtifactOrchestrator.ts',
        x: 725,
        y: 95,
        metrics: { latency: '580ms', symbols: 29, coupling: '0.14' },
        upstream: ['dag'],
        downstream: ['sqlite'],
        desc: 'Synthesizes all 6 documentation files grounded strictly in verified AST context windows.'
      },
      {
        id: 'sqlite',
        label: 'SQLite WAL Persistence',
        type: 'Storage',
        module: 'src/storage/SqliteSnapshotStore.ts',
        x: 725,
        y: 245,
        metrics: { latency: '0.8ms', symbols: 12, coupling: '0.08' },
        upstream: ['dag', 'gemini'],
        downstream: [],
        desc: 'Persists immutable commit-indexed documentation bundles and topology graphs in SQLite.'
      }
    ],
    edges: [
      { from: 'ingest', to: 'manifest', label: 'TarStream' },
      { from: 'ingest', to: 'ast', label: 'SourceAST' },
      { from: 'manifest', to: 'dag', label: 'PkgGraph' },
      { from: 'ast', to: 'dag', label: 'SymbolTable' },
      { from: 'dag', to: 'gemini', label: 'DAGContext' },
      { from: 'dag', to: 'sqlite', label: 'TopologyJSON' },
      { from: 'gemini', to: 'sqlite', label: '6x Markdown' }
    ],
    artifacts: {
      'README.md': {
        size: '14.2 KB',
        tokens: '3,410',
        updated: 'Synced to @8f4d2a1',
        content: `# ARCHON ENGINE — Deterministic Codebase Intelligence

![Build Status](https://img.shields.io/badge/AST_Engine-Passing-A3B85C) ![SQLite WAL](https://img.shields.io/badge/Storage-SQLite_WAL-71853B)

ARCHON transforms public and private GitHub repositories into deterministic architectural topologies and six standardized engineering documentation files.

## Core Capabilities
- **Zero-Clone Streaming**: Ingests repository tarballs directly into memory buffers.
- **Multi-Language AST Parsing**: Extracts classes, methods, and call graphs across TypeScript, Python, Rust, and Go.
- **AI Grounded Synthesis**: Generates 6 Markdown specs with zero hallucinated file paths.

\`\`\`bash
# Run local codebase analysis
npm install && npm run archon:analyze -- --repo https://github.com/archon-labs/archon-engine
\`\`\``
      },
      'PROJECT_OVERVIEW.md': {
        size: '19.8 KB',
        tokens: '4,820',
        updated: 'Synced to @8f4d2a1',
        content: `# PROJECT OVERVIEW // archon-labs/archon-engine

## 1. Executive Domain Taxonomy
The repository is partitioned into four strictly decoupled bounded contexts:
1. **Ingestion Layer (\`src/ingestion\`)**: Handles GitHub REST/GraphQL archive streaming and workspace detection.
2. **AST & Topology Core (\`src/ast-parser\`)**: Runs Tree-sitter grammars and Tarjan cycle detection.
3. **Synthesis Engine (\`src/gemini-synthesizer\`)**: Compiles AST context slices into structured synthesis prompts.
4. **Persistence Layer (\`src/storage\`)**: Commit-keyed SQLite WAL snapshot storage.

## 2. Language & Complexity Telemetry
- **Primary Runtime**: Node.js 22 + TypeScript 5.6 (Strict Mode)
- **Total Lines of Code**: 42,180 LOC across 142 modules`
      },
      'ARCHITECTURE.md': {
        size: '28.4 KB',
        tokens: '6,940',
        updated: 'Synced to @8f4d2a1',
        content: `# SYSTEM ARCHITECTURE // DIRECTED ACYCLIC GRAPH (DAG)

## 1. High-Level Pipeline Topology
All repository payloads traverse a strictly unidirectional pipeline:

\`\`\`
[GitHub Tarball Stream] ──► [TreeSitterBridge] ──► [DependencyDAG] ──► [AI Synthesizer] ──► [SQLite WAL]
\`\`\`

## 2. Subsystem Coupling & Stability Metrics
- **Instability Index (I)**: \`0.18\` (Highly stable core domain; zero circular dependencies).
- **Critical Hot-Path**: \`TreeSitterBridge.extractClasses()\` processes ~65,000 AST tokens/sec.`
      },
      'INSTALLATION.md': {
        size: '11.6 KB',
        tokens: '2,790',
        updated: 'Synced to @8f4d2a1',
        content: `# INSTALLATION & DETERMINISTIC BOOTSTRAP

## Prerequisites
- **Node.js**: \`>= 20.11.0\`
- **SQLite3**: Native WAL support enabled
- **Environment Variables**: \`GEMINI_API_KEY\` and optional \`GITHUB_TOKEN\`

\`\`\`bash
git clone https://github.com/archon-labs/archon-engine.git
cd archon-engine
npm ci
cp .env.example .env
npm run db:migrate && npm run dev
\`\`\``
      },
      'API_DOCUMENTATION.md': {
        size: '24.1 KB',
        tokens: '5,610',
        updated: 'Synced to @8f4d2a1',
        content: `# API DOCUMENTATION // REST & IPC CONTRACTS

## POST \`/api/v1/repositories/analyze\`
Initiates an asynchronous AST deconstruction and AI synthesis job.

\`\`\`json
{
  "repositoryUrl": "https://github.com/archon-labs/archon-engine",
  "branch": "main",
  "forceReindex": false
}
\`\`\`

## GET \`/api/v1/repositories/:commitSha/artifacts\`
Returns all 6 synthesized Markdown documentation files and the 3D DAG node-edge payload from SQLite.`
      },
      'CODE_EXPLANATION.md': {
        size: '31.5 KB',
        tokens: '7,490',
        updated: 'Synced to @8f4d2a1',
        content: `# AST-GROUNDED CODE EXPLANATION

## 1. \`TreeSitterBridge.ts\` (Lines 114–298)
Walks the concrete syntax tree using a zero-allocation cursor and populates the symbol table with exported interfaces, classes, and call signatures.

## 2. \`DependencyDAG.ts\` (Lines 82–210)
Implements Tarjan's strongly connected components algorithm in \`O(V + E)\` time to guarantee acyclic module boundaries before invoking Google Gemini.`
      }
    }
  },
  'vercel/next.js': {
    name: 'vercel/next.js',
    url: 'https://github.com/vercel/next.js',
    branch: 'canary',
    commit: 'c91a4e2',
    stars: '128k',
    loc: '318,400',
    filesCount: 1840,
    parseTime: '4.12s',
    languages: [
      { name: 'TypeScript', pct: 62, color: '#A3B85C' },
      { name: 'Rust (Turbopack)', pct: 29, color: '#71853B' },
      { name: 'JavaScript', pct: 9, color: '#526328' }
    ],
    tree: [
      {
        name: 'packages/next',
        type: 'dir',
        children: [
          {
            name: 'src/server',
            type: 'dir',
            children: [
              {
                name: 'next-server.ts',
                type: 'file',
                lines: 1420,
                complexity: 'High',
                symbols: ['NextNodeServer', 'renderToResponse()', 'handleRequest()']
              },
              {
                name: 'app-render.tsx',
                type: 'file',
                lines: 1680,
                complexity: 'High',
                symbols: ['renderToHTMLOrFlight()', 'createFlightStream()']
              }
            ]
          }
        ]
      }
    ],
    nodes: [
      {
        id: 'ingest',
        label: 'Edge / Node Router',
        type: 'Entrypoint',
        module: 'packages/next/src/server/next-server.ts',
        x: 120,
        y: 165,
        metrics: { latency: '14ms', symbols: 92, coupling: '0.24' },
        upstream: [],
        downstream: ['ast'],
        desc: 'Dispatches incoming HTTP requests to App Router RSC pipelines or Pages Router.'
      },
      {
        id: 'ast',
        label: 'RSC Flight Streamer',
        type: 'Core',
        module: 'packages/next/src/server/app-render.tsx',
        x: 420,
        y: 165,
        metrics: { latency: '38ms', symbols: 118, coupling: '0.22' },
        upstream: ['ingest'],
        downstream: ['sqlite'],
        desc: 'Serializes React Server Component trees into streaming Flight payloads.'
      },
      {
        id: 'sqlite',
        label: 'Turbopack Incremental Cache',
        type: 'Storage',
        module: 'crates/next-core/src/cache.rs',
        x: 700,
        y: 165,
        metrics: { latency: '1.2ms', symbols: 54, coupling: '0.11' },
        upstream: ['ast'],
        downstream: [],
        desc: 'Rust-backed persistent task graph cache for instant HMR and ISR revalidation.'
      }
    ],
    edges: [
      { from: 'ingest', to: 'ast', label: 'RequestCtx' },
      { from: 'ast', to: 'sqlite', label: 'FlightPayload' }
    ],
    artifacts: {
      'README.md': {
        size: '16.4 KB',
        tokens: '3,920',
        updated: 'Synced to @c91a4e2',
        content: `# NEXT.JS CANARY — Architectural Synthesis via ARCHON\n\nComplete monorepo deconstruction covering \`packages/next\` and \`crates/turbopack\`.`
      },
      'PROJECT_OVERVIEW.md': {
        size: '22.0 KB',
        tokens: '5,100',
        updated: 'Synced to @c91a4e2',
        content: `# PROJECT OVERVIEW // vercel/next.js\n\nHybrid TypeScript + Rust architecture powering React Server Components and Turbopack.`
      },
      'ARCHITECTURE.md': {
        size: '34.8 KB',
        tokens: '8,120',
        updated: 'Synced to @c91a4e2',
        content: `# ARCHITECTURE // vercel/next.js\n\n## App Router RSC Pipeline\nStreams Flight payloads from \`app-render.tsx\` with granular Suspense boundaries.`
      },
      'INSTALLATION.md': {
        size: '12.1 KB',
        tokens: '2,840',
        updated: 'Synced to @c91a4e2',
        content: `# INSTALLATION // vercel/next.js\n\nRequires Node.js 20+, pnpm 9+, and Rust toolchain for Turbopack crates.`
      },
      'API_DOCUMENTATION.md': {
        size: '29.4 KB',
        tokens: '6,800',
        updated: 'Synced to @c91a4e2',
        content: `# API DOCUMENTATION // NextNodeServer & AppRouter\n\nDocumented internal server routing hooks, middleware matchers, and cache handlers.`
      },
      'CODE_EXPLANATION.md': {
        size: '36.2 KB',
        tokens: '8,540',
        updated: 'Synced to @c91a4e2',
        content: `# CODE EXPLANATION // RSC Flight Serialization\n\nDeep AST walkthrough of \`renderToHTMLOrFlight()\` inside \`app-render.tsx\`.`
      }
    }
  },
  'facebook/react': {
    name: 'facebook/react',
    url: 'https://github.com/facebook/react',
    branch: 'main',
    commit: '7b3e910',
    stars: '231k',
    loc: '245,900',
    filesCount: 1190,
    parseTime: '3.08s',
    languages: [
      { name: 'JavaScript (Flow)', pct: 78, color: '#A3B85C' },
      { name: 'TypeScript', pct: 16, color: '#71853B' },
      { name: 'C++ / Config', pct: 6, color: '#526328' }
    ],
    tree: [
      {
        name: 'packages/react-reconciler',
        type: 'dir',
        children: [
          {
            name: 'src',
            type: 'dir',
            children: [
              {
                name: 'ReactFiberWorkLoop.js',
                type: 'file',
                lines: 2890,
                complexity: 'High',
                symbols: ['workLoopConcurrent()', 'performUnitOfWork()', 'commitRoot()']
              }
            ]
          }
        ]
      }
    ],
    nodes: [
      {
        id: 'ingest',
        label: 'Scheduler Priority Queue',
        type: 'Entrypoint',
        module: 'packages/scheduler/src/Scheduler.js',
        x: 130,
        y: 165,
        metrics: { latency: '5ms', symbols: 34, coupling: '0.14' },
        upstream: [],
        downstream: ['ast'],
        desc: 'Cooperative time-slicing scheduler managing lane priorities.'
      },
      {
        id: 'ast',
        label: 'Fiber Reconciler WorkLoop',
        type: 'Core',
        module: 'packages/react-reconciler/src/ReactFiberWorkLoop.js',
        x: 425,
        y: 165,
        metrics: { latency: '16ms', symbols: 142, coupling: '0.26' },
        upstream: ['ingest'],
        downstream: ['sqlite'],
        desc: 'Interruptible Fiber tree traversal computing side-effect flags.'
      },
      {
        id: 'sqlite',
        label: 'Host Commit Renderer',
        type: 'Storage',
        module: 'packages/react-dom-bindings/src/client/ReactFiberConfigDOM.js',
        x: 700,
        y: 165,
        metrics: { latency: '4ms', symbols: 68, coupling: '0.15' },
        upstream: ['ast'],
        downstream: [],
        desc: 'Flushes atomic DOM mutations during the synchronous commit phase.'
      }
    ],
    edges: [
      { from: 'ingest', to: 'ast', label: 'LaneTask' },
      { from: 'ast', to: 'sqlite', label: 'EffectList' }
    ],
    artifacts: {
      'README.md': {
        size: '15.1 KB',
        tokens: '3,600',
        updated: 'Synced to @7b3e910',
        content: `# REACT CORE — Architectural Synthesis via ARCHON\n\n Complete Fiber Reconciler, Scheduler, and Server Components topology.`
      },
      'PROJECT_OVERVIEW.md': {
        size: '20.4 KB',
        tokens: '4,910',
        updated: 'Synced to @7b3e910',
        content: `# PROJECT OVERVIEW // facebook/react\n\nDecoupled reconciler and host-renderer architecture.`
      },
      'ARCHITECTURE.md': {
        size: '32.0 KB',
        tokens: '7,600',
        updated: 'Synced to @7b3e910',
        content: `# ARCHITECTURE // Concurrent Fiber Lanes\n\nBitmask lane scheduling and double-buffered Fiber trees.`
      },
      'INSTALLATION.md': {
        size: '10.8 KB',
        tokens: '2,490',
        updated: 'Synced to @7b3e910',
        content: `# INSTALLATION // facebook/react\n\nWorkspace bootstrap and fixture verification commands.`
      },
      'API_DOCUMENTATION.md': {
        size: '25.9 KB',
        tokens: '6,120',
        updated: 'Synced to @7b3e910',
        content: `# API DOCUMENTATION // Reconciler & Hooks Dispatcher\n\nInternal Fiber dispatcher contracts and host config hooks.`
      },
      'CODE_EXPLANATION.md': {
        size: '38.4 KB',
        tokens: '8,980',
        updated: 'Synced to @7b3e910',
        content: `# CODE EXPLANATION // ReactFiberWorkLoop.js\n\nLine-by-line AST breakdown of \`performUnitOfWork\` and \`completeUnitOfWork\`.`
      }
    }
  }
};

const WORKFLOW_STEPS = [
  {
    step: '01',
    code: 'INGEST_STREAM',
    title: 'GitHub Tarball In-Memory Streaming',
    latency: '210ms avg',
    desc: 'Submit any public or authenticated GitHub URL. ARCHON streams the compressed repository archive directly into memory buffers without slow disk clones.',
    terminal: `$ archon ingest https://github.com/archon-labs/archon-engine
[STREAM] Resolved HEAD -> main@8f4d2a1 (142 files, 42,180 LOC)
[MEMORY] Zero-disk tarball decompression completed in 208ms`
  },
  {
    step: '02',
    code: 'AST_DECONSTRUCT',
    title: 'Multi-Language Tree-Sitter AST Parsing',
    latency: '640ms avg',
    desc: 'Executes parallel Tree-sitter grammars to extract every class, function signature, interface, and cross-file import statement.',
    terminal: `[AST] Parsed 142 modules across TypeScript, Rust, and SQL
[SYMBOLS] Indexed 1,842 functions, 312 classes, 940 type contracts`
  },
  {
    step: '03',
    code: 'DAG_TOPOLOGY',
    title: 'Directed Acyclic Graph & Coupling Matrix',
    latency: '310ms avg',
    desc: 'Constructs the system-wide Directed Acyclic Graph (DAG), calculates module instability metrics, and verifies zero circular dependencies.',
    terminal: `[DAG] Constructed 6 architectural layers & 418 directed edges
[TARJAN] 0 circular dependencies detected • Mean Coupling I = 0.18`
  },
  {
    step: '04',
    code: 'AI_SYNTHESIS',
    title: 'AST-Grounded AI Synthesis',
    latency: '580ms avg',
    desc: 'Feeds deterministic AST slices into AI synthesis to produce all 6 standardized Markdown files with exact file and line citations.',
    terminal: `[SYNTHESIS] Synthesizing 6 artifacts with deterministic AST citations...
[OK] Generated README, OVERVIEW, ARCHITECTURE, INSTALL, API, CODE_EXPLANATION`
  },
  {
    step: '05',
    code: 'SQLITE_EXPLORE',
    title: 'SQLite WAL Persistence & Workbench Export',
    latency: '0.8ms cache',
    desc: 'Snapshots the complete topology and 6 Markdown artifacts into SQLite WAL storage for instant exploration and one-click bundle export.',
    terminal: `[SQLITE] Snapshot committed -> sha256:8f4d2a1 (WAL mode)
[READY] Workbench & 6-Artifact Studio ready for inspection`
  }
];

export default function App() {
  // Theme state (Dark default per spec)
  const [theme, setTheme] = useState('dark');
  const isDark = theme === 'dark';

  // Primary View Router ('landing' | 'dashboard')
  const [currentView, setCurrentViewState] = useState('landing');
  const setCurrentView = (view: string) => {
    if (view === 'dashboard') {
      window.location.assign('/dashboard');
      return;
    }
    if (view === 'landing') setCurrentViewState('landing');
  };
  const [dashboardTab, setDashboardTab] = useState('overview'); // 'overview' | 'topology' | 'docs' | 'ast' | 'risk'
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Dynamic Repository Registry
  const [repositories, setRepositories] = useState(SAMPLE_REPOS);
  const [selectedRepoKey, setSelectedRepoKey] = useState('archon-labs/archon-engine');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStage, setAnalysisStage] = useState(4);
  const [analysisLog, setAnalysisLog] = useState('READY // COMMIT 8f4d2a1 INDEXED IN SQLITE');

  // Dashboard Modals & Command Palette
  const [showNewRepoModal, setShowNewRepoModal] = useState(false);
  const [newRepoModalUrl, setNewRepoModalUrl] = useState('');
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  // 3D DAG & Topology Controls
  const [dagLayerFilter, setDagLayerFilter] = useState('ALL');
  const [dagTilt, setDagTilt] = useState(22);
  const [dagRotation, setDagRotation] = useState(-8);
  const [animatePulses, setAnimatePulses] = useState(true);

  // Workbench & Studio interactive states
  const [selectedNodeId, setSelectedNodeId] = useState('ast');
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [activeHeroArtifact, setActiveHeroArtifact] = useState('ARCHITECTURE.md');
  const [selectedFile, setSelectedFile] = useState('TreeSitterBridge.ts');

  // Landing Workflow & 6-Artifact Explorer state
  const [activeWorkflowStep, setActiveWorkflowStep] = useState(0);
  const [explorerArtifact, setExplorerArtifact] = useState('ARCHITECTURE.md');
  const [explorerViewMode, setExplorerViewMode] = useState('rendered');
  const [copiedArtifact, setCopiedArtifact] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState(null);
  const [aiRefinePrompt, setAiRefinePrompt] = useState('');
  const [isRefiningDoc, setIsRefiningDoc] = useState(false);

  const workbenchRef = useRef(null);
  const landingRootRef = useRef<HTMLDivElement | null>(null);
  const { scrollToTarget } = useLandingMotion({
    active: currentView === 'landing',
    rootRef: landingRootRef,
  });

  const currentRepo = repositories[selectedRepoKey] || repositories['archon-labs/archon-engine'];
  const activeNode = useMemo(
    () => currentRepo.nodes.find((n) => n.id === (hoveredNodeId || selectedNodeId)) || currentRepo.nodes[0],
    [currentRepo, hoveredNodeId, selectedNodeId]
  );

  // Global Keyboard shortcut Cmd/Ctrl + K
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (currentView === 'dashboard') {
          setShowCommandPalette((prev) => !prev);
        } else {
          setCurrentView('dashboard');
        }
      }
      if (e.key === 'Escape') {
        setShowCommandPalette(false);
        setShowNewRepoModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentView]);

  // Synthesize dataset for any custom GitHub URL
  const ensureRepoDataset = (rawUrl) => {
    const cleaned = (rawUrl || '').trim().replace(/\/+$/, '');
    const match = cleaned.match(/github\.com\/([^/]+\/[^/]+)/i);
    const extractedKey = match
      ? match[1].replace(/\.git$/, '')
      : cleaned.includes('/') && !cleaned.startsWith('http')
      ? cleaned
      : 'archon-labs/archon-engine';

    if (repositories[extractedKey]) {
      return extractedKey;
    }

    const base = repositories['archon-labs/archon-engine'];
    const repoShort = extractedKey.split('/')[1] || 'repository';
    const customRepo = {
      ...base,
      name: extractedKey,
      url: `https://github.com/${extractedKey}`,
      branch: 'main',
      commit: Math.random().toString(16).substring(2, 9),
      stars: '1.9k',
      loc: '34,620',
      filesCount: 118,
      parseTime: '1.62s',
      artifacts: {
        ...base.artifacts,
        'README.md': {
          ...base.artifacts['README.md'],
          content: `# ${repoShort.toUpperCase()} — Architectural Synthesis (via ARCHON)\n\n![Status](https://img.shields.io/badge/ARCHON-Indexed-A3B85C)\n\nSynthesized directly from \`https://github.com/${extractedKey}\`. ARCHON extracted 118 source modules, mapped the Directed Acyclic Graph (DAG), and generated all 6 standardized engineering documentation files.\n\n## Quickstart\n\`\`\`bash\ngit clone https://github.com/${extractedKey}.git\ncd ${repoShort}\nnpm install && npm run build\n\`\`\``
        }
      }
    };

    setRepositories((prev) => ({ ...prev, [extractedKey]: customRepo }));
    return extractedKey;
  };

  // Multi-stage analysis simulation + automatic Dashboard redirection
  const runAnalysisSimulation = (targetUrl, redirectToDashboard = true) => {
    const urlToUse = targetUrl || repoInput;
    let matchedKey = 'archon-labs/archon-engine';
    if (urlToUse.toLowerCase().includes('next')) matchedKey = 'vercel/next.js';
    else if (urlToUse.toLowerCase().includes('react')) matchedKey = 'facebook/react';
    else if (urlToUse.toLowerCase().includes('archon')) matchedKey = 'archon-labs/archon-engine';
    else matchedKey = ensureRepoDataset(urlToUse);

    setIsAnalyzing(true);
    setAnalysisStage(0);
    setAnalysisLog('[01/04] STREAMING GITHUB TARBALL ARCHIVE IN MEMORY...');

    setTimeout(() => {
      setAnalysisStage(1);
      setAnalysisLog('[02/04] EXTRACTING AST SYMBOLS & CALL GRAPH EDGES...');
    }, 360);

    setTimeout(() => {
      setAnalysisStage(2);
      setAnalysisLog('[03/04] COMPUTING DAG TOPOLOGY & COUPLING MATRIX...');
    }, 740);

    setTimeout(() => {
      setAnalysisStage(3);
      setAnalysisLog('[04/04] SYNTHESIZING 6 ARTIFACTS VIA AI ENGINE...');
    }, 1120);

    setTimeout(() => {
      setSelectedRepoKey(matchedKey);
      setSelectedNodeId('ast');
      setIsAnalyzing(false);
      setAnalysisStage(4);
      setAnalysisLog('COMPLETE // 6 ARTIFACTS SYNTHESIZED & CACHED IN SQLITE');
      setShowNewRepoModal(false);
      if (redirectToDashboard) {
        setCurrentView('dashboard');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 1500);
  };

  const handlePresetRepoSelect = (key, openDash = false) => {
    const url = repositories[key].url;
    setRepoInput(url);
    setSelectedRepoKey(key);
    if (openDash) {
      runAnalysisSimulation(url, true);
    }
  };

  const handleCopyMarkdown = (filename, text) => {
    navigator.clipboard?.writeText(text);
    setCopiedArtifact(true);
    setTimeout(() => setCopiedArtifact(false), 1800);
  };

  const handleDownloadMarkdown = (filename, text) => {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setDownloadedNotice(filename);
    setTimeout(() => setDownloadedNotice(null), 2200);
  };

  const handleDownloadAllBundle = () => {
    const combined = ARTIFACT_KEYS.map(
      (k) =>
        `================================================================================\nFILE: ${k.id} (${currentRepo.name}@${currentRepo.commit})\n================================================================================\n\n${
          currentRepo.artifacts[k.id]?.content || ''
        }\n\n`
    ).join('\n');
    handleDownloadMarkdown(`${currentRepo.name.replace('/', '_')}_ARCHON_6_DOCS_BUNDLE.md`, combined);
  };

  const handleAiRefineArtifact = () => {
    if (!aiRefinePrompt.trim()) return;
    setIsRefiningDoc(true);
    const promptText = aiRefinePrompt;
    setTimeout(() => {
      const existing = currentRepo.artifacts[explorerArtifact]?.content || '';
      const appended = `${existing}\n\n## AI Architectural Addendum (${promptText})\n- **Verified AST Scope**: Cross-checked against \`${currentRepo.name}@${currentRepo.commit}\`.\n- **Runtime Contract**: Enforces strict module encapsulation with zero circular dependencies across ${currentRepo.filesCount} parsed files.`;
      setRepositories((prev) => ({
        ...prev,
        [selectedRepoKey]: {
          ...prev[selectedRepoKey],
          artifacts: {
            ...prev[selectedRepoKey].artifacts,
            [explorerArtifact]: {
              ...prev[selectedRepoKey].artifacts[explorerArtifact],
              updated: 'Refined just now via AI',
              content: appended
            }
          }
        }
      }));
      setAiRefinePrompt('');
      setIsRefiningDoc(false);
    }, 600);
  };

  const scrollToSection = (id) => {
    scrollToTarget(id);
  };

  // Flatten all files from currentRepo.tree
  const flattenedFiles = useMemo(() => {
    const list = [];
    const walk = (items, prefix = '') => {
      items.forEach((item) => {
        if (item.type === 'dir') {
          walk(item.children || [], `${prefix}${item.name}/`);
        } else {
          list.push({
            ...item,
            path: `${prefix}${item.name}`
          });
        }
      });
    };
    walk(currentRepo.tree || []);
    return list;
  }, [currentRepo]);

  // Exact Prompt Color Tokens
  const palette = {
    bg: isDark ? 'bg-[#0B0F10]' : 'bg-[#F5F6F1]',
    surface: isDark ? 'bg-[#151C1D]' : 'bg-[#FFFFFF]',
    surfaceElevated: isDark ? 'bg-[#111718]' : 'bg-[#ECEEE6]',
    hoverSurface: isDark ? 'hover:bg-[#1C2526]' : 'hover:bg-[#E5E8DD]',
    border: isDark ? 'border-[#232E30]' : 'border-[#DCE0D6]',
    textPrimary: isDark ? 'text-[#E6EBE3]' : 'text-[#17201D]',
    textMuted: isDark ? 'text-[#8C9A96]' : 'text-[#5A6561]',
    accentText: isDark ? 'text-[#A3B85C]' : 'text-[#71853B]',
    accentBg: isDark ? 'bg-[#A3B85C]' : 'bg-[#71853B]',
    accentBorder: isDark ? 'border-[#A3B85C]' : 'border-[#71853B]',
    accentHex: isDark ? '#A3B85C' : '#71853B',
    gridColor: isDark ? 'rgba(163, 184, 92, 0.045)' : 'rgba(113, 133, 59, 0.06)'
  };

  // ==========================================================================
  // VIEW 2: FULL DEVELOPER DASHBOARD / WORKBENCH
  // ==========================================================================
  if (currentView === 'dashboard') {
    const activeFileObj =
      flattenedFiles.find((f) => f.name === selectedFile) ||
      flattenedFiles[0] || {
        name: 'TreeSitterBridge.ts',
        path: 'src/ast-parser/TreeSitterBridge.ts',
        lines: 890,
        complexity: 'High',
        symbols: ['ASTGraphBuilder', 'extractClasses()', 'resolveImports()']
      };

    const filteredNodes = currentRepo.nodes.filter((n) => {
      if (dagLayerFilter === 'ALL') return true;
      return n.type.toLowerCase().includes(dagLayerFilter.toLowerCase());
    });

    return (
      <div
        className={`min-h-screen flex ${palette.bg} ${palette.textPrimary} font-sans selection:bg-[#A3B85C]/30 selection:text-[#A3B85C] transition-colors duration-200`}
      >
        {/* LEFT COLLAPSIBLE DEVELOPER SIDEBAR */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-16' : 'w-64'
          } shrink-0 border-r ${palette.border} ${palette.surface} flex flex-col justify-between transition-all duration-200 z-30`}
        >
          <div>
            <div className={`h-14 px-3.5 border-b ${palette.border} flex items-center justify-between`}>
              <button
                onClick={() => setCurrentView('landing')}
                className="flex items-center gap-2.5 group text-left focus:outline-none"
                title="Return to ARCHON Landing Page"
              >
                <div
                  className={`w-8 h-8 border ${palette.border} ${palette.surfaceElevated} flex items-center justify-center shrink-0`}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M12 2L3 20H8.5L12 12.5L15.5 20H21L12 2Z"
                      stroke={palette.accentHex}
                      strokeWidth="2"
                    />
                  </svg>
                </div>
                {!sidebarCollapsed && (
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold tracking-[0.16em] text-xs">ARCHON</span>
                      <span className={`font-mono text-[9px] px-1 py-0.2 border ${palette.border} ${palette.accentText}`}>
                        OS
                      </span>
                    </div>
                    <span className={`text-[10px] font-mono ${palette.textMuted} flex items-center gap-1`}>
                      <ArrowLeft className="w-2.5 h-2.5" /> Landing Page
                    </span>
                  </div>
                )}
              </button>

              <button
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className={`p-1.5 border ${palette.border} ${palette.hoverSurface} ${palette.textMuted}`}
                title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
              >
                <Sliders className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* + Analyze New Repository CTA */}
            <div className="p-3">
              <button
                onClick={() => setShowNewRepoModal(true)}
                className={`w-full py-2 px-3 ${palette.accentBg} ${
                  isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
                } font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 hover:opacity-90 transition-opacity`}
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                {!sidebarCollapsed && <span>Analyze New Repo</span>}
              </button>
            </div>

            {/* Primary Workspace Navigation */}
            <div className="px-2 py-1">
              {!sidebarCollapsed && (
                <div className={`px-2 py-1.5 font-mono text-[10px] uppercase tracking-wider ${palette.textMuted}`}>
                  Workspace Views
                </div>
              )}
              <nav className="space-y-1">
                {[
                  { id: 'overview', label: 'Overview & Telemetry', icon: LayoutDashboard, badge: 'LIVE' },
                  { id: 'topology', label: 'Architecture & 3D DAG', icon: Network, badge: '3D' },
                  { id: 'docs', label: 'Documentation Suite', icon: BookOpen, badge: '6 .MD' },
                  { id: 'ast', label: 'AST & Code Intelligence', icon: Braces, badge: currentRepo.filesCount },
                  { id: 'risk', label: 'Dependency & Risk Matrix', icon: ShieldCheck, badge: '0 CYC' }
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = dashboardTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setDashboardTab(tab.id)}
                      className={`w-full px-2.5 py-2 text-xs font-mono flex items-center justify-between transition-colors border-l-2 ${
                        active
                          ? `${palette.accentBorder} ${palette.surfaceElevated} ${palette.accentText} font-semibold`
                          : `border-transparent ${palette.textMuted} ${palette.hoverSurface}`
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        {!sidebarCollapsed && <span className="truncate">{tab.label}</span>}
                      </span>
                      {!sidebarCollapsed && (
                        <span
                          className={`text-[9px] px-1.5 py-0.5 border ${
                            active ? `${palette.accentBorder} ${palette.accentText}` : `${palette.border} ${palette.textMuted}`
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Indexed Repositories Switcher */}
            {!sidebarCollapsed && (
              <div className={`mt-4 pt-4 border-t ${palette.border} px-3`}>
                <div className="flex items-center justify-between mb-2">
                  <span className={`font-mono text-[10px] uppercase tracking-wider ${palette.textMuted}`}>
                    Indexed Repositories
                  </span>
                  <span className={`font-mono text-[10px] ${palette.accentText}`}>
                    {Object.keys(repositories).length} SQLITE
                  </span>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {Object.keys(repositories).map((repoKey) => {
                    const r = repositories[repoKey];
                    const isSel = selectedRepoKey === repoKey;
                    return (
                      <button
                        key={repoKey}
                        onClick={() => {
                          setSelectedRepoKey(repoKey);
                          setRepoInput(r.url);
                        }}
                        className={`w-full text-left p-2 border transition-colors font-mono text-xs ${
                          isSel
                            ? `${palette.accentBorder} ${palette.surfaceElevated}`
                            : `${palette.border} ${palette.bg} ${palette.hoverSurface}`
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold truncate text-[11px]">{repoKey}</span>
                          <span className="w-1.5 h-1.5 rounded-full bg-[#A3B85C] shrink-0" />
                        </div>
                        <div className={`flex items-center justify-between text-[10px] ${palette.textMuted} mt-1`}>
                          <span>@{r.commit}</span>
                          <span>{r.filesCount} files</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Engine Runtime Card */}
          <div className={`p-3 border-t ${palette.border} ${palette.surfaceElevated} font-mono text-[11px]`}>
            {!sidebarCollapsed ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#A3B85C] animate-pulse" />
                    <span className="font-semibold">AI REASONING ENGINE</span>
                  </span>
                  <span className={palette.accentText}>AST GROUNDED</span>
                </div>
                <div className={`text-[10px] ${palette.textMuted} flex justify-between`}>
                  <span>SQLite WAL Cache</span>
                  <span>0.8ms R/W</span>
                </div>
                <button
                  onClick={() => setCurrentView('landing')}
                  className={`w-full mt-1 py-1.5 border ${palette.border} ${palette.bg} ${palette.hoverSurface} text-center text-[11px] flex items-center justify-center gap-1.5`}
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Back to Landing Page</span>
                </button>
              </div>
            ) : (
              <button
                onClick={() => setCurrentView('landing')}
                className="w-full flex justify-center py-1"
                title="Back to Landing Page"
              >
                <ArrowLeft className={`w-4 h-4 ${palette.accentText}`} />
              </button>
            )}
          </div>
        </aside>

        {/* MAIN WORKSPACE COLUMN */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Global Header */}
          <header
            className={`h-14 px-4 sm:px-6 border-b ${palette.border} ${palette.surface} flex items-center justify-between gap-4 sticky top-0 z-20`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                onClick={() => setCurrentView('landing')}
                className={`px-2 py-1 border ${palette.border} ${palette.surfaceElevated} ${palette.hoverSurface} font-mono text-xs flex items-center gap-1 shrink-0`}
              >
                <ArrowLeft className="w-3 h-3" />
                <span className="hidden sm:inline">Landing</span>
              </button>

              <span className={palette.textMuted}>/</span>
              <span className="font-mono text-xs font-semibold truncate">{currentRepo.name}</span>
              <span
                className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 border ${palette.border} ${palette.bg} font-mono text-[11px] ${palette.accentText}`}
              >
                <GitBranch className="w-3 h-3" />
                {currentRepo.branch}@{currentRepo.commit}
              </span>
              <span
                className={`hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 border ${palette.border} ${palette.bg} font-mono text-[10px] ${palette.textMuted}`}
              >
                <Database className="w-3 h-3 text-[#A3B85C]" />
                SQLite Synced ({currentRepo.parseTime})
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setShowCommandPalette(true)}
                className={`h-8 px-3 border ${palette.border} ${palette.bg} ${palette.hoverSurface} font-mono text-xs flex items-center gap-2 ${palette.textMuted}`}
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Search AST & Docs...</span>
                <kbd className={`px-1.5 py-0.2 text-[10px] border ${palette.border}`}>⌘K</kbd>
              </button>

              <button
                onClick={() => runAnalysisSimulation(currentRepo.url, false)}
                disabled={isAnalyzing}
                className={`h-8 px-2.5 border ${palette.border} ${palette.bg} ${palette.hoverSurface} font-mono text-xs flex items-center gap-1.5`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin text-[#A3B85C]' : ''}`} />
                <span className="hidden lg:inline">{isAnalyzing ? 'Indexing...' : 'Re-Index'}</span>
              </button>

              <button
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                className={`h-8 px-2.5 border ${palette.border} ${palette.bg} ${palette.hoverSurface} flex items-center gap-1.5 font-mono text-xs`}
              >
                {isDark ? <Sun className="w-3.5 h-3.5 text-[#A3B85C]" /> : <Moon className="w-3.5 h-3.5 text-[#71853B]" />}
              </button>

              <button
                onClick={handleDownloadAllBundle}
                className={`h-8 px-3.5 ${palette.accentBg} ${
                  isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
                } font-mono text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 hover:opacity-90`}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Export 6 Docs</span>
              </button>
            </div>
          </header>

          {isAnalyzing && (
            <div className={`px-6 py-2 border-b ${palette.accentBorder} ${palette.surfaceElevated} flex items-center justify-between font-mono text-xs`}>
              <span className={`flex items-center gap-2 ${palette.accentText}`}>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                {analysisLog}
              </span>
              <span className={palette.textMuted}>STAGE {analysisStage + 1} OF 4</span>
            </div>
          )}

          {downloadedNotice && (
            <div className={`mx-6 mt-4 p-3 border ${palette.accentBorder} ${palette.surfaceElevated} flex items-center justify-between font-mono text-xs`}>
              <span className={palette.accentText}>
                [ARCHON EXPORT] Generated & downloaded {downloadedNotice}
              </span>
              <CheckCircle2 className={`w-4 h-4 ${palette.accentText}`} />
            </div>
          )}

          {/* DASHBOARD TAB ROUTER */}
          <main className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-6">
            {dashboardTab === 'overview' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {[
                    {
                      label: 'TOTAL SOURCE & AST NODES',
                      value: currentRepo.loc,
                      sub: `${currentRepo.filesCount} parsed modules`,
                      badge: '100% AST'
                    },
                    {
                      label: 'DAG COUPLING INDEX',
                      value: '0.18',
                      sub: '0 circular dependencies detected',
                      badge: 'OPTIMAL'
                    },
                    {
                      label: 'DOCUMENTATION COVERAGE',
                      value: '6 / 6',
                      sub: 'All 6 Markdown specs grounded',
                      badge: 'VERIFIED'
                    },
                    {
                      label: 'PIPELINE LATENCY',
                      value: currentRepo.parseTime,
                      sub: 'Cached in SQLite WAL store',
                      badge: '<2ms HIT'
                    }
                  ].map((kpi, i) => (
                    <div
                      key={i}
                      className={`p-4 border ${palette.border} ${palette.surface} flex flex-col justify-between`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] mb-2">
                        <span className={palette.textMuted}>{kpi.label}</span>
                        <span className={`px-1.5 py-0.5 border ${palette.accentBorder} ${palette.accentText}`}>
                          {kpi.badge}
                        </span>
                      </div>
                      <div className="text-2xl sm:text-3xl font-mono font-bold tracking-tight my-1">
                        {kpi.value}
                      </div>
                      <div className={`text-xs font-mono ${palette.textMuted}`}>{kpi.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Topology Mini-Map */}
                  <div className={`lg:col-span-8 border ${palette.border} ${palette.surface} flex flex-col justify-between`}>
                    <div className={`p-4 border-b ${palette.border} ${palette.surfaceElevated} flex flex-wrap items-center justify-between gap-2`}>
                      <div className="flex items-center gap-2">
                        <Network className={`w-4 h-4 ${palette.accentText}`} />
                        <span className="font-mono text-xs font-bold uppercase tracking-wider">
                          SYSTEM ARCHITECTURE TOPOLOGY // {currentRepo.name}
                        </span>
                      </div>
                      <button
                        onClick={() => setDashboardTab('topology')}
                        className={`font-mono text-xs ${palette.accentText} hover:underline flex items-center gap-1`}
                      >
                        <span>Open 3D Interactive DAG</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="relative h-[300px] p-2 bg-[#0B0F10]/30">
                      <svg viewBox="0 0 820 330" className="w-full h-full select-none">
                        {currentRepo.edges.map((edge, idx) => {
                          const fromNode = currentRepo.nodes.find((n) => n.id === edge.from);
                          const toNode = currentRepo.nodes.find((n) => n.id === edge.to);
                          if (!fromNode || !toNode) return null;
                          const isHighlighted = activeNode.id === edge.from || activeNode.id === edge.to;
                          return (
                            <line
                              key={idx}
                              x1={fromNode.x}
                              y1={fromNode.y}
                              x2={toNode.x}
                              y2={toNode.y}
                              stroke={isHighlighted ? palette.accentHex : isDark ? '#2A3739' : '#C4CBC0'}
                              strokeWidth={isHighlighted ? '2.2' : '1.2'}
                              strokeDasharray={isHighlighted ? 'none' : '4 3'}
                            />
                          );
                        })}
                        {currentRepo.nodes.map((node) => {
                          const isSelected = activeNode.id === node.id;
                          return (
                            <g
                              key={node.id}
                              transform={`translate(${node.x - 78}, ${node.y - 28})`}
                              onClick={() => setSelectedNodeId(node.id)}
                              className="cursor-pointer"
                            >
                              <rect
                                width="156"
                                height="56"
                                fill={isSelected ? (isDark ? '#1C2526' : '#ECEEE6') : isDark ? '#151C1D' : '#FFFFFF'}
                                stroke={isSelected ? palette.accentHex : isDark ? '#2C393B' : '#CBD0C4'}
                                strokeWidth={isSelected ? '2' : '1.2'}
                              />
                              <rect
                                width="156"
                                height="15"
                                fill={isSelected ? palette.accentHex : isDark ? '#1E282A' : '#E5E8DF'}
                              />
                              <text
                                x="8"
                                y="11"
                                fontSize="8.5"
                                fontFamily="monospace"
                                fontWeight="bold"
                                fill={isSelected ? (isDark ? '#0B0F10' : '#FFFFFF') : palette.accentHex}
                              >
                                {node.type.toUpperCase()}
                              </text>
                              <text
                                x="10"
                                y="33"
                                fontSize="11"
                                fontFamily="sans-serif"
                                fontWeight="600"
                                fill={isDark ? '#E6EBE3' : '#17201D'}
                              >
                                {node.label}
                              </text>
                              <text
                                x="10"
                                y="47"
                                fontSize="8.5"
                                fontFamily="monospace"
                                fill={isDark ? '#8C9A96' : '#5A6561'}
                              >
                                {node.metrics.symbols} symbols • I={node.metrics.coupling}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    <div className={`p-3.5 border-t ${palette.border} ${palette.surfaceElevated} flex flex-wrap items-center justify-between gap-2 font-mono text-xs`}>
                      <div>
                        <span className={`font-bold ${palette.accentText}`}>[{activeNode.label}]</span>{' '}
                        <span className={palette.textMuted}>{activeNode.desc}</span>
                      </div>
                      <button
                        onClick={() => setDashboardTab('ast')}
                        className={`px-2.5 py-1 border ${palette.border} ${palette.bg} text-[11px] shrink-0`}
                      >
                        Inspect AST Symbols →
                      </button>
                    </div>
                  </div>

                  {/* Language & Telemetry Breakdown */}
                  <div className={`lg:col-span-4 border ${palette.border} ${palette.surface} p-5 flex flex-col justify-between`}>
                    <div>
                      <div className="flex items-center justify-between font-mono text-xs font-bold uppercase mb-4">
                        <span>LANGUAGE & AST BREAKDOWN</span>
                        <span className={palette.accentText}>{currentRepo.filesCount} FILES</span>
                      </div>

                      <div className="h-2.5 w-full flex overflow-hidden mb-4 bg-[#0B0F10]">
                        {currentRepo.languages.map((lang) => (
                          <div
                            key={lang.name}
                            style={{ width: `${lang.pct}%`, backgroundColor: lang.color }}
                          />
                        ))}
                      </div>

                      <div className="space-y-2 font-mono text-xs mb-6">
                        {currentRepo.languages.map((lang) => (
                          <div key={lang.name} className="flex items-center justify-between">
                            <span className="flex items-center gap-2">
                              <span className="w-2.5 h-2.5 inline-block" style={{ backgroundColor: lang.color }} />
                              <span>{lang.name}</span>
                            </span>
                            <span className="font-semibold">{lang.pct}%</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className={`p-3.5 border ${palette.border} ${palette.bg} font-mono text-[11px] space-y-2`}>
                      <div className={`text-[10px] uppercase ${palette.accentText} font-bold`}>
                        // RECENT ENGINE TELEMETRY
                      </div>
                      <div className="flex justify-between">
                        <span className={palette.textMuted}>[TAR STREAM]</span>
                        <span>In-Memory Verified</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={palette.textMuted}>[TREE-SITTER]</span>
                        <span>{currentRepo.loc} LOC Parsed</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={palette.textMuted}>[AI SYNTHESIS]</span>
                        <span className={palette.accentText}>6/6 Docs Synthesized</span>
                      </div>
                      <div className="flex justify-between">
                        <span className={palette.textMuted}>[SQLITE WAL]</span>
                        <span>SHA {currentRepo.commit} Cached</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* All 6 Documentation Cards */}
                <div className={`border ${palette.border} ${palette.surface} p-5`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <span className={`font-mono text-[11px] uppercase ${palette.accentText}`}>
                        // SYNTHESIZED DOCUMENTATION SUITE (6 FILES)
                      </span>
                      <h3 className="text-lg font-semibold">
                        Standardized Engineering Artifacts for {currentRepo.name}
                      </h3>
                    </div>
                    <button
                      onClick={() => setDashboardTab('docs')}
                      className={`px-3.5 py-1.5 border ${palette.accentBorder} ${palette.accentText} font-mono text-xs flex items-center gap-1.5`}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Open Full 6-Doc Studio</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {ARTIFACT_KEYS.map((art) => {
                      const doc = currentRepo.artifacts[art.id];
                      return (
                        <div
                          key={art.id}
                          className={`p-4 border ${palette.border} ${palette.bg} flex flex-col justify-between transition-colors`}
                        >
                          <div>
                            <div className="flex items-center justify-between font-mono text-xs mb-2">
                              <span className="font-bold flex items-center gap-2">
                                <span className={`px-1.5 py-0.5 border ${palette.border} ${palette.accentText} text-[10px]`}>
                                  {art.badge}
                                </span>
                                {art.id}
                              </span>
                              <span className={`text-[11px] ${palette.textMuted}`}>{doc?.size}</span>
                            </div>
                            <p className={`text-xs ${palette.textMuted} mb-4 leading-relaxed`}>
                              {art.desc}
                            </p>
                          </div>

                          <div className="flex items-center justify-between pt-3 border-t border-dashed border-[#232E30] font-mono text-[11px]">
                            <button
                              onClick={() => {
                                setExplorerArtifact(art.id);
                                setDashboardTab('docs');
                              }}
                              className={`${palette.accentText} hover:underline flex items-center gap-1`}
                            >
                              <span>Inspect Spec</span>
                              <ChevronRight className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => handleDownloadMarkdown(art.id, doc?.content || '')}
                              className={`${palette.textMuted} flex items-center gap-1`}
                            >
                              <Download className="w-3 h-3" />
                              <span>.MD</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: INTERACTIVE 3D DAG TOPOLOGY */}
            {dashboardTab === 'topology' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className={`lg:col-span-8 border ${palette.border} ${palette.surface} flex flex-col justify-between overflow-hidden`}>
                  <div className={`p-4 border-b ${palette.border} ${palette.surfaceElevated} flex flex-wrap items-center justify-between gap-3`}>
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <Compass className={`w-4 h-4 ${palette.accentText}`} />
                      <span className="font-bold uppercase">3D ISOMETRIC DAG TOPOLOGY</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      {['ALL', 'Entrypoint', 'Core', 'Storage'].map((layer) => (
                        <button
                          key={layer}
                          onClick={() => setDagLayerFilter(layer)}
                          className={`px-2.5 py-1 border ${
                            dagLayerFilter === layer
                              ? `${palette.accentBorder} ${palette.accentText} ${palette.bg}`
                              : `${palette.border} ${palette.textMuted}`
                          }`}
                        >
                          {layer}
                        </button>
                      ))}
                      <button
                        onClick={() => setAnimatePulses(!animatePulses)}
                        className={`px-2.5 py-1 border ${
                          animatePulses ? `${palette.accentBorder} ${palette.accentText}` : `${palette.border} ${palette.textMuted}`
                        }`}
                      >
                        Pulses: {animatePulses ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  <div
                    className="relative h-[460px] flex items-center justify-center overflow-hidden bg-[#0B0F10]/60"
                    style={{ perspective: '1100px' }}
                  >
                    <div
                      className="w-full h-full transition-transform duration-300 flex items-center justify-center"
                      style={{
                        transform: `rotateX(${dagTilt}deg) rotateZ(${dagRotation}deg) scale(0.95)`
                      }}
                    >
                      <svg viewBox="0 0 820 330" className="w-full h-full select-none">
                        <defs>
                          <marker
                            id="dag-arrow"
                            viewBox="0 0 10 10"
                            refX="8"
                            refY="5"
                            markerWidth="6"
                            markerHeight="6"
                            orient="auto-start-reverse"
                          >
                            <path d="M 0 1 L 10 5 L 0 9 z" fill={palette.accentHex} />
                          </marker>
                        </defs>

                        {[60, 120, 180, 240, 300].map((y) => (
                          <line key={y} x1="20" y1={y} x2="800" y2={y} stroke={isDark ? '#182224' : '#DCE0D6'} strokeDasharray="3 3" />
                        ))}
                        {[140, 280, 420, 560, 700].map((x) => (
                          <line key={x} x1={x} y1="10" x2={x} y2="320" stroke={isDark ? '#182224' : '#DCE0D6'} strokeDasharray="3 3" />
                        ))}

                        {currentRepo.edges.map((edge, idx) => {
                          const fromNode = currentRepo.nodes.find((n) => n.id === edge.from);
                          const toNode = currentRepo.nodes.find((n) => n.id === edge.to);
                          if (!fromNode || !toNode) return null;
                          const isHighlighted = activeNode.id === edge.from || activeNode.id === edge.to;
                          const midX = (fromNode.x + toNode.x) / 2;
                          const midY = (fromNode.y + toNode.y) / 2;

                          return (
                            <g key={idx}>
                              <line
                                x1={fromNode.x}
                                y1={fromNode.y}
                                x2={toNode.x}
                                y2={toNode.y}
                                stroke={isHighlighted ? palette.accentHex : '#324245'}
                                strokeWidth={isHighlighted ? '2.5' : '1.4'}
                                markerEnd="url(#dag-arrow)"
                              />
                              {animatePulses && (
                                <circle r="3.5" fill={palette.accentHex}>
                                  <animateMotion
                                    dur={`${1.6 + (idx % 3) * 0.5}s`}
                                    repeatCount="indefinite"
                                    path={`M${fromNode.x},${fromNode.y} L${toNode.x},${toNode.y}`}
                                  />
                                </circle>
                              )}
                              <rect
                                x={midX - 44}
                                y={midY - 9}
                                width="88"
                                height="18"
                                fill={isDark ? '#0B0F10' : '#FFFFFF'}
                                stroke={isHighlighted ? palette.accentHex : '#232E30'}
                              />
                              <text
                                x={midX}
                                y={midY + 3}
                                textAnchor="middle"
                                fontSize="8.5"
                                fontFamily="monospace"
                                fill={isHighlighted ? palette.accentHex : '#8C9A96'}
                              >
                                {edge.label}
                              </text>
                            </g>
                          );
                        })}

                        {filteredNodes.map((node) => {
                          const isSelected = activeNode.id === node.id;
                          return (
                            <g
                              key={node.id}
                              transform={`translate(${node.x - 80}, ${node.y - 32})`}
                              onClick={() => setSelectedNodeId(node.id)}
                              className="cursor-pointer"
                            >
                              <rect
                                x="6"
                                y="6"
                                width="160"
                                height="64"
                                fill={isSelected ? 'rgba(163, 184, 92, 0.22)' : 'rgba(0,0,0,0.45)'}
                              />
                              <rect
                                width="160"
                                height="64"
                                fill={isSelected ? (isDark ? '#1C2526' : '#ECEEE6') : isDark ? '#151C1D' : '#FFFFFF'}
                                stroke={isSelected ? palette.accentHex : '#2E3D40'}
                                strokeWidth={isSelected ? '2.2' : '1.2'}
                              />
                              <rect
                                width="160"
                                height="16"
                                fill={isSelected ? palette.accentHex : '#1E282A'}
                              />
                              <text
                                x="8"
                                y="11"
                                fontSize="8.5"
                                fontFamily="monospace"
                                fontWeight="bold"
                                fill={isSelected ? '#0B0F10' : palette.accentHex}
                              >
                                {node.type.toUpperCase()}
                              </text>
                              <text
                                x="152"
                                y="11"
                                textAnchor="end"
                                fontSize="8"
                                fontFamily="monospace"
                                fill={isSelected ? '#0B0F10' : '#8C9A96'}
                              >
                                {node.metrics.latency}
                              </text>
                              <text
                                x="10"
                                y="35"
                                fontSize="11"
                                fontFamily="sans-serif"
                                fontWeight="600"
                                fill={isDark ? '#E6EBE3' : '#17201D'}
                              >
                                {node.label}
                              </text>
                              <text
                                x="10"
                                y="51"
                                fontSize="8.5"
                                fontFamily="monospace"
                                fill="#8C9A96"
                              >
                                {node.module.slice(-24)}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>

                  <div className={`p-3.5 border-t ${palette.border} ${palette.surfaceElevated} flex flex-wrap items-center justify-between gap-4 font-mono text-xs`}>
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-2">
                        <span className={palette.textMuted}>3D PITCH ({dagTilt}°):</span>
                        <input
                          type="range"
                          min="0"
                          max="42"
                          value={dagTilt}
                          onChange={(e) => setDagTilt(Number(e.target.value))}
                          className="accent-[#A3B85C]"
                        />
                      </label>
                      <label className="flex items-center gap-2">
                        <span className={palette.textMuted}>YAW ({dagRotation}°):</span>
                        <input
                          type="range"
                          min="-25"
                          max="25"
                          value={dagRotation}
                          onChange={(e) => setDagRotation(Number(e.target.value))}
                          className="accent-[#A3B85C]"
                        />
                      </label>
                    </div>
                    <button
                      onClick={() => {
                        setDagTilt(22);
                        setDagRotation(-8);
                      }}
                      className={`px-2.5 py-1 border ${palette.border} ${palette.bg} text-[11px]`}
                    >
                      Reset Isometric Camera
                    </button>
                  </div>
                </div>

                {/* Selected Node Inspector */}
                <div className={`lg:col-span-4 border ${palette.border} ${palette.surface} p-5 flex flex-col justify-between`}>
                  <div>
                    <div className={`font-mono text-[10px] uppercase ${palette.accentText} mb-1`}>
                      // SELECTED NODE TELEMETRY
                    </div>
                    <h3 className="text-xl font-semibold mb-1">{activeNode.label}</h3>
                    <div className={`font-mono text-xs ${palette.textMuted} mb-4 pb-3 border-b ${palette.border}`}>
                      {activeNode.module}
                    </div>

                    <p className={`text-xs ${palette.textMuted} leading-relaxed mb-5`}>
                      {activeNode.desc}
                    </p>

                    <div className="grid grid-cols-3 gap-2 font-mono text-xs mb-6">
                      <div className={`p-2.5 border ${palette.border} ${palette.bg}`}>
                        <div className={`text-[10px] ${palette.textMuted}`}>LATENCY</div>
                        <div className="font-bold mt-0.5">{activeNode.metrics.latency}</div>
                      </div>
                      <div className={`p-2.5 border ${palette.border} ${palette.bg}`}>
                        <div className={`text-[10px] ${palette.textMuted}`}>SYMBOLS</div>
                        <div className="font-bold mt-0.5">{activeNode.metrics.symbols}</div>
                      </div>
                      <div className={`p-2.5 border ${palette.border} ${palette.bg}`}>
                        <div className={`text-[10px] ${palette.textMuted}`}>COUPLING</div>
                        <div className={`font-bold mt-0.5 ${palette.accentText}`}>{activeNode.metrics.coupling}</div>
                      </div>
                    </div>

                    <div className="space-y-3 font-mono text-xs">
                      <div>
                        <div className={`text-[10px] uppercase ${palette.textMuted} mb-1`}>
                          UPSTREAM CALLERS ({activeNode.upstream.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeNode.upstream.length === 0 ? (
                            <span className={`text-[11px] ${palette.textMuted}`}>Root Entrypoint</span>
                          ) : (
                            activeNode.upstream.map((u) => (
                              <button
                                key={u}
                                onClick={() => setSelectedNodeId(u)}
                                className={`px-2 py-1 border ${palette.border} ${palette.bg} text-[11px]`}
                              >
                                ← {u}
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      <div>
                        <div className={`text-[10px] uppercase ${palette.textMuted} mb-1`}>
                          DOWNSTREAM DEPENDENCIES ({activeNode.downstream.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeNode.downstream.length === 0 ? (
                            <span className={`text-[11px] ${palette.textMuted}`}>Terminal Sink Node</span>
                          ) : (
                            activeNode.downstream.map((d) => (
                              <button
                                key={d}
                                onClick={() => setSelectedNodeId(d)}
                                className={`px-2 py-1 border ${palette.accentBorder} ${palette.accentText} ${palette.bg} text-[11px]`}
                              >
                                → {d}
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setExplorerArtifact('ARCHITECTURE.md');
                      setDashboardTab('docs');
                    }}
                    className={`w-full mt-6 py-2.5 ${palette.accentBg} ${
                      isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
                    } font-mono text-xs font-bold uppercase tracking-wider`}
                  >
                    View Full ARCHITECTURE.md Spec
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: 6-ARTIFACT DOCUMENTATION STUDIO */}
            {dashboardTab === 'docs' && (
              <div className={`grid min-w-0 grid-cols-1 lg:grid-cols-12 border ${palette.border} ${palette.surface} overflow-hidden`}>
                <div className={`min-w-0 lg:col-span-4 border-b lg:border-b-0 lg:border-r ${palette.border} flex flex-col`}>
                  <div className="divide-y divide-[#232E30]">
                    <div className={`p-4 ${palette.surfaceElevated} font-mono text-xs flex items-center justify-between gap-3`}>
                      <span className="font-bold uppercase">6 STANDARDIZED ARTIFACTS</span>
                      <span className={palette.accentText}>100% READY</span>
                    </div>
                    {ARTIFACT_KEYS.map((art) => {
                      const isSel = explorerArtifact === art.id;
                      const meta = currentRepo.artifacts[art.id];
                      return (
                        <button
                          key={art.id}
                          onClick={() => setExplorerArtifact(art.id)}
                          className={`w-full text-left p-4 transition-colors relative min-w-0 ${
                            isSel ? palette.surfaceElevated : palette.hoverSurface
                          }`}
                        >
                          {isSel && <div className={`absolute top-0 bottom-0 left-0 w-1 ${palette.accentBg}`} />}
                          <div className="flex items-center justify-between gap-3 font-mono text-xs mb-1">
                            <span className="font-bold flex min-w-0 items-center gap-2">
                              <span className={palette.accentText}>{art.badge}.</span>
                              <span className="truncate">{art.id}</span>
                            </span>
                            <span className={`shrink-0 text-[11px] ${palette.textMuted}`}>{meta?.size}</span>
                          </div>
                          <p className={`text-xs ${palette.textMuted} pl-5 leading-relaxed`}>{art.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className={`p-4 border-t ${palette.border} ${palette.surfaceElevated}`}>
                    <div className={`font-mono text-[10px] uppercase ${palette.accentText} mb-2 flex items-center gap-1.5`}>
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>REFINE {explorerArtifact} WITH AI</span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={aiRefinePrompt}
                        onChange={(e) => setAiRefinePrompt(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleAiRefineArtifact()}
                        placeholder="e.g. Add security boundary table..."
                        className={`flex-1 px-2.5 py-1.5 text-xs font-mono border ${palette.border} ${palette.bg} focus:outline-none`}
                      />
                      <button
                        onClick={handleAiRefineArtifact}
                        disabled={isRefiningDoc}
                        className={`px-3 py-1.5 ${palette.accentBg} ${
                          isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
                        } font-mono text-xs font-bold`}
                      >
                        {isRefiningDoc ? '...' : 'Run'}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="min-w-0 lg:col-span-8 flex flex-col">
                  <div className={`p-4 border-b ${palette.border} ${palette.surfaceElevated} flex flex-wrap items-center justify-between gap-3`}>
                    <div className="flex min-w-0 items-center gap-2 font-mono text-sm font-bold">
                      <FileCode className={`w-4 h-4 ${palette.accentText}`} />
                      <span className="truncate">{explorerArtifact}</span>
                      <span className={`hidden shrink-0 text-xs font-normal md:inline ${palette.textMuted}`}>
                        ({currentRepo.artifacts[explorerArtifact]?.tokens} tokens • {currentRepo.artifacts[explorerArtifact]?.updated})
                      </span>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-xs">
                      {['rendered', 'raw', 'citations'].map((mode) => (
                        <button
                          key={mode}
                          onClick={() => setExplorerViewMode(mode)}
                          className={`px-2.5 py-1 border uppercase text-[11px] ${
                            explorerViewMode === mode
                              ? `${palette.accentBorder} ${palette.accentText} ${palette.bg}`
                              : `${palette.border} ${palette.textMuted}`
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                      <button
                        onClick={() =>
                          handleCopyMarkdown(explorerArtifact, currentRepo.artifacts[explorerArtifact]?.content || '')
                        }
                        className={`px-2.5 py-1 border ${palette.border} ${palette.bg} flex items-center gap-1`}
                      >
                        {copiedArtifact ? <Check className="w-3.5 h-3.5 text-[#A3B85C]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedArtifact ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        onClick={() =>
                          handleDownloadMarkdown(explorerArtifact, currentRepo.artifacts[explorerArtifact]?.content || '')
                        }
                        className={`px-3 py-1 ${palette.accentBg} ${
                          isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
                        } font-semibold flex items-center gap-1`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.MD</span>
                      </button>
                    </div>
                  </div>

                  <div className="min-h-[540px] max-h-[calc(100vh-220px)] overflow-y-auto p-6 sm:p-8 font-mono text-xs leading-relaxed break-words">
                    {explorerViewMode === 'raw' && (
                      <pre className="whitespace-pre-wrap leading-6">{currentRepo.artifacts[explorerArtifact]?.content}</pre>
                    )}

                    {explorerViewMode === 'citations' && (
                      <div className="space-y-3">
                        <div className={`p-3 border ${palette.accentBorder} ${palette.bg}`}>
                          <div className={`font-bold ${palette.accentText} mb-1`}>
                            AST GROUNDING CITATION LOG FOR {explorerArtifact}
                          </div>
                          <p className={palette.textMuted}>
                            Every section in this file is deterministically linked to concrete AST nodes in {currentRepo.name}@{currentRepo.commit}.
                          </p>
                        </div>
                        {flattenedFiles.map((file, i) => (
                          <div key={i} className={`p-3 border ${palette.border} ${palette.bg} flex items-center justify-between`}>
                            <div>
                              <div className="font-semibold">{file.path}</div>
                              <div className={`text-[11px] ${palette.textMuted}`}>
                                Symbols cited: {file.symbols?.join(', ')}
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 border ${palette.border} ${palette.accentText} text-[10px]`}>
                              {file.lines} lines verified
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {explorerViewMode === 'rendered' && (
                      <div className="space-y-4 min-w-0">
                        {currentRepo.artifacts[explorerArtifact]?.content.split('\n\n').map((block, i) => {
                          if (block.startsWith('# ')) {
                            return (
                              <h3 key={i} className={`text-xl font-sans font-semibold pb-2 border-b ${palette.border}`}>
                                {block.replace('# ', '')}
                              </h3>
                            );
                          }
                          if (block.startsWith('## ')) {
                            return (
                              <h4 key={i} className={`text-sm font-mono uppercase tracking-wider ${palette.accentText} pt-2`}>
                                {block.replace('## ', '')}
                              </h4>
                            );
                          }
                          if (block.startsWith('```')) {
                            const clean = block.replace(/```[a-z]*\n?/gi, '').replace(/```$/, '');
                            return (
                              <pre key={i} className={`p-4 border ${palette.border} ${palette.bg} overflow-x-auto text-[11px] leading-5 ${palette.accentText}`}>
                                {clean}
                              </pre>
                            );
                          }
                          return (
                            <p key={i} className="font-sans text-sm leading-relaxed whitespace-pre-line break-words">
                              {block}
                            </p>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: AST EXPLORER & CODE INTELLIGENCE */}
            {dashboardTab === 'ast' && (
              <div className={`grid grid-cols-1 lg:grid-cols-12 border ${palette.border} ${palette.surface}`}>
                <div className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r ${palette.border} p-4`}>
                  <div className="font-mono text-xs font-bold uppercase mb-3 flex items-center justify-between">
                    <span>PARSED REPOSITORY FILES</span>
                    <span className={palette.accentText}>{flattenedFiles.length} MODULES</span>
                  </div>
                  <div className="space-y-1 font-mono text-xs">
                    {flattenedFiles.map((f, i) => {
                      const active = activeFileObj.name === f.name;
                      return (
                        <button
                          key={i}
                          onClick={() => setSelectedFile(f.name)}
                          className={`w-full text-left p-2.5 border transition-colors flex items-center justify-between ${
                            active
                              ? `${palette.accentBorder} ${palette.surfaceElevated} ${palette.accentText}`
                              : `${palette.border} ${palette.bg} ${palette.hoverSurface}`
                          }`}
                        >
                          <span className="truncate flex items-center gap-2">
                            <FileCode className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{f.path}</span>
                          </span>
                          <span className="text-[10px] opacity-75 shrink-0">{f.lines}L</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-8 p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-dashed border-[#232E30]">
                    <div>
                      <span className={`font-mono text-[10px] uppercase ${palette.accentText}`}>
                        // CONCRETE SYNTAX TREE INSPECTOR
                      </span>
                      <h3 className="text-xl font-mono font-bold">{activeFileObj.path}</h3>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className={`px-2.5 py-1 border ${palette.border} ${palette.bg}`}>
                        LOC: {activeFileObj.lines}
                      </span>
                      <span className={`px-2.5 py-1 border ${palette.accentBorder} ${palette.accentText}`}>
                        Complexity: {activeFileObj.complexity}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h4 className="font-mono text-xs uppercase tracking-wider mb-3">
                      EXTRACTED SYMBOLS, CLASSES & CALL SIGNATURES
                    </h4>
                    <div className={`border ${palette.border} ${palette.bg} font-mono text-xs divide-y divide-[#232E30]`}>
                      {(activeFileObj.symbols || []).map((sym, idx) => (
                        <div key={idx} className="p-3.5 flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <Braces className={`w-4 h-4 ${palette.accentText}`} />
                            <span className="font-semibold">{sym}</span>
                          </div>
                          <span className={`text-[11px] ${palette.textMuted}`}>
                            Exported • Line {24 + idx * 48}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className={`p-4 border ${palette.border} ${palette.surfaceElevated} space-y-2`}>
                    <div className={`font-mono text-xs font-bold ${palette.accentText} flex items-center gap-1.5`}>
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>AI ARCHITECTURAL ROLE SUMMARY</span>
                    </div>
                    <p className={`text-xs ${palette.textMuted} leading-relaxed`}>
                      Module <code className="font-mono">{activeFileObj.path}</code> serves as a deterministic building block inside{' '}
                      <strong>{currentRepo.name}</strong>. Its exported symbols ({activeFileObj.symbols?.join(', ')}) are cross-referenced inside{' '}
                      <code className="font-mono">CODE_EXPLANATION.md</code> and <code className="font-mono">ARCHITECTURE.md</code>.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: DEPENDENCY & RISK MATRIX */}
            {dashboardTab === 'risk' && (
              <div className={`border ${palette.border} ${palette.surface} p-6 space-y-6`}>
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-dashed border-[#232E30]">
                  <div>
                    <div className={`font-mono text-xs uppercase ${palette.accentText}`}>
                      // TARJAN STRONGLY CONNECTED COMPONENTS & COUPLING AUDIT
                    </div>
                    <h3 className="text-2xl font-semibold mt-1">
                      Architectural Risk & Module Instability Matrix
                    </h3>
                  </div>
                  <span className={`px-3 py-1.5 border ${palette.accentBorder} ${palette.accentText} font-mono text-xs`}>
                    0 CIRCULAR DEPENDENCIES DETECTED
                  </span>
                </div>

                <div className={`border ${palette.border} ${palette.bg} overflow-x-auto font-mono text-xs`}>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className={`border-b ${palette.border} ${palette.surfaceElevated} text-[10px] uppercase ${palette.textMuted}`}>
                        <th className="py-3 px-4">Subsystem Node</th>
                        <th className="py-3 px-4">Module Path</th>
                        <th className="py-3 px-4">Fan-In / Fan-Out</th>
                        <th className="py-3 px-4">Instability (I)</th>
                        <th className="py-3 px-4 text-right">Audit Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#232E30]">
                      {currentRepo.nodes.map((n) => (
                        <tr key={n.id} className={palette.hoverSurface}>
                          <td className="py-3 px-4 font-bold">{n.label}</td>
                          <td className={`py-3 px-4 ${palette.textMuted}`}>{n.module}</td>
                          <td className="py-3 px-4">
                            {n.upstream.length} in / {n.downstream.length} out
                          </td>
                          <td className="py-3 px-4">{n.metrics.coupling}</td>
                          <td className={`py-3 px-4 text-right ${palette.accentText}`}>CLEAN DAG</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </main>
        </div>

        {/* + ANALYZE NEW REPOSITORY MODAL */}
        {showNewRepoModal && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className={`w-full max-w-lg border ${palette.accentBorder} ${palette.surface} p-6 relative`}>
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-dashed border-[#232E30]">
                <span className={`font-mono text-xs font-bold uppercase ${palette.accentText}`}>
                  // INGEST NEW GITHUB REPOSITORY
                </span>
                <button onClick={() => setShowNewRepoModal(false)} className={palette.textMuted}>
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className={`text-xs ${palette.textMuted} mb-4`}>
                Enter any public GitHub URL. ARCHON will stream the repository archive in memory, construct the AST & DAG topology, and generate all 6 Markdown artifacts.
              </p>

              <div className="flex gap-2 mb-4">
                <input
                  type="text"
                  value={newRepoModalUrl}
                  onChange={(e) => setNewRepoModalUrl(e.target.value)}
                  onKeyDown={(e) =>
                    e.key === 'Enter' &&
                    runAnalysisSimulation(newRepoModalUrl || 'https://github.com/archon-labs/archon-engine', true)
                  }
                  placeholder="https://github.com/owner/repository"
                  className={`flex-1 px-3 py-2.5 border ${palette.border} ${palette.bg} font-mono text-xs focus:outline-none`}
                  autoFocus
                />
                <button
                  onClick={() =>
                    runAnalysisSimulation(newRepoModalUrl || 'https://github.com/archon-labs/archon-engine', true)
                  }
                  className={`px-5 py-2.5 ${palette.accentBg} ${
                    isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
                  } font-mono text-xs font-bold uppercase`}
                >
                  Analyze
                </button>
              </div>

              <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                <span className={palette.textMuted}>Presets:</span>
                {Object.keys(SAMPLE_REPOS).map((k) => (
                  <button
                    key={k}
                    onClick={() => runAnalysisSimulation(SAMPLE_REPOS[k].url, true)}
                    className={`px-2 py-0.5 border ${palette.border} ${palette.bg}`}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* COMMAND PALETTE MODAL (⌘K) */}
        {showCommandPalette && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-24 p-4">
            <div className={`w-full max-w-xl border ${palette.accentBorder} ${palette.surface} overflow-hidden`}>
              <div className={`p-3.5 border-b ${palette.border} flex items-center gap-2.5`}>
                <Search className={`w-4 h-4 ${palette.accentText}`} />
                <input
                  type="text"
                  value={commandQuery}
                  onChange={(e) => setCommandQuery(e.target.value)}
                  placeholder="Jump to artifact, AST module, or workspace view..."
                  className="w-full bg-transparent font-mono text-xs focus:outline-none"
                  autoFocus
                />
                <button
                  onClick={() => setShowCommandPalette(false)}
                  className={`font-mono text-[10px] px-1.5 py-0.5 border ${palette.border}`}
                >
                  ESC
                </button>
              </div>

              <div className="p-2 max-h-80 overflow-y-auto divide-y divide-[#232E30] font-mono text-xs">
                <div className="py-1.5 px-2">
                  <div className={`text-[10px] uppercase ${palette.textMuted} mb-1`}>6 Documentation Artifacts</div>
                  {ARTIFACT_KEYS.filter((a) => a.id.toLowerCase().includes(commandQuery.toLowerCase())).map((art) => (
                    <button
                      key={art.id}
                      onClick={() => {
                        setExplorerArtifact(art.id);
                        setDashboardTab('docs');
                        setShowCommandPalette(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between ${palette.hoverSurface}`}
                    >
                      <span>{art.id}</span>
                      <span className={`text-[10px] ${palette.accentText}`}>Open in Studio →</span>
                    </button>
                  ))}
                </div>

                <div className="py-1.5 px-2">
                  <div className={`text-[10px] uppercase ${palette.textMuted} mb-1`}>Architecture Nodes</div>
                  {currentRepo.nodes
                    .filter((n) => n.label.toLowerCase().includes(commandQuery.toLowerCase()))
                    .map((n) => (
                      <button
                        key={n.id}
                        onClick={() => {
                          setSelectedNodeId(n.id);
                          setDashboardTab('topology');
                          setShowCommandPalette(false);
                        }}
                        className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between ${palette.hoverSurface}`}
                      >
                        <span>{n.label}</span>
                        <span className={`text-[10px] ${palette.textMuted}`}>{n.module}</span>
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==========================================================================
  // VIEW 1: FUTURISTIC REFERENCE 2 ("EMBERLINE"-INSPIRED) LANDING PAGE
  // ==========================================================================
  return (
    <div
      ref={landingRootRef}
      data-motion="page-shell"
      className={`min-h-screen ${palette.bg} ${palette.textPrimary} font-sans selection:bg-[#A3B85C]/30 selection:text-[#A3B85C] transition-colors duration-200 relative overflow-x-hidden`}
      style={{
        backgroundImage: `
          linear-gradient(to right, ${palette.gridColor} 1px, transparent 1px),
          linear-gradient(to bottom, ${palette.gridColor} 1px, transparent 1px)
        `,
        backgroundSize: '48px 48px'
      }}
    >
      {/* Top Ambient Technical Horizon Line */}
      <div
        className="pointer-events-none fixed top-0 left-0 right-0 h-[1px] z-50"
        style={{
          background: `linear-gradient(90deg, transparent 0%, ${palette.accentHex} 50%, transparent 100%)`,
          opacity: 0.45
        }}
      />

      {/* SECTION 1 — NAVIGATION */}
      <header
        data-motion="hero-nav"
        className={`sticky top-0 z-40 backdrop-blur-md ${
          isDark ? 'bg-[#0B0F10]/85' : 'bg-[#F5F6F1]/85'
        } border-b ${palette.border} transition-colors duration-200`}
      >
        <div className="max-w-[1400px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <a href="#top" className="flex items-center gap-3 group focus:outline-none transition-transform duration-300 hover:scale-[1.02]">
              <div
                className={`w-9 h-9 border ${palette.border} ${palette.surface} flex items-center justify-center relative transition-colors`}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 2L3 20H8.5L12 12.5L15.5 20H21L12 2Z"
                    stroke={palette.accentHex}
                    strokeWidth="1.75"
                    strokeLinejoin="miter"
                  />
                  <line x1="7" y1="15.5" x2="17" y2="15.5" stroke="currentColor" strokeWidth="1.5" />
                  <rect x="10.5" y="2" width="3" height="3" fill={palette.accentHex} />
                </svg>
              </div>

              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold tracking-[0.18em] text-sm">ARCHON</span>
                </div>
                <span className={`text-[10px] font-mono tracking-wider ${palette.textMuted} hidden sm:inline`}>
                  CODEBASE INTELLIGENCE ENGINE
                </span>
              </div>
            </a>
          </div>

          {/* Center Floating Pill Navigation (Reference 2 Style) */}
          <nav
            className={`hidden md:flex items-center gap-1 px-2 py-1 border ${palette.border} ${
              isDark ? 'bg-[#151C1D]/90' : 'bg-[#FFFFFF]/90'
            } backdrop-blur-md`}
          >
            {[
              { label: 'Workbench', target: 'workbench' },
              { label: 'Pipeline', target: 'workflow' },
              { label: '6 Artifacts', target: 'artifacts' },
              { label: 'Capabilities', target: 'capabilities' }
            ].map((item) => (
              <button
                key={item.target}
                onClick={() => scrollToSection(item.target)}
                className={`px-3 py-1 text-xs font-mono uppercase tracking-wider ${palette.textMuted} ${palette.hoverSurface} transition-colors archon-nav-link`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Right Controls: Theme Switcher + Launch Dashboard */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              title={`Switch to ${isDark ? 'Light' : 'Dark'} Mode`}
              className={`h-9 px-3 border ${palette.border} ${palette.surface} ${palette.hoverSurface} flex items-center gap-2 text-xs font-mono transition-colors`}
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-[#A3B85C]" />
                  <span className="hidden sm:inline text-[11px]">LIGHT</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#71853B]" />
                  <span className="hidden sm:inline text-[11px]">DARK</span>
                </>
              )}
            </button>

            <button
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`h-9 px-4 ${palette.accentBg} ${
                isDark ? 'text-[#0B0F10]' : 'text-[#FFFFFF]'
              } font-mono text-xs font-bold tracking-wider uppercase flex items-center gap-2 hover:opacity-90 transition-all archon-button-glow`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Launch Dashboard</span>
            </button>
          </div>
        </div>
      </header>

      {/* SECTION 2 — REFERENCE 2 ("EMBERLINE") 3D FIBER-OPTIC HERO */}
      <section id="top" className={`relative border-b ${palette.border} overflow-hidden`}>
        <div className="relative min-h-[690px] flex flex-col justify-between">
          <AstFiberConduitCanvas isDark={isDark} isAnalyzing={isAnalyzing} />

          <div className="relative z-10 max-w-[1400px] w-full mx-auto px-4 sm:px-8 pt-12 pb-14 flex-1 flex flex-col justify-between">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span
                data-motion="hero-eyebrow"
                className="font-mono text-xs tracking-[0.22em] uppercase text-[#a3e635] font-semibold inline-block"
              >
                THE CODEBASE INTELLIGENCE LAYER
              </span>

              <button
                data-motion="hero-cta"
                onClick={() => setCurrentView('dashboard')}
                className={`font-mono text-xs ${palette.accentText} hover:underline flex items-center gap-1 transition-colors group`}
              >
                <span>Open the Engineering Cockpit</span>
                <ArrowUpRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
                <span className="sr-only">↗</span>
              </button>
            </div>

            {/* Asymmetric Split Layout with Sequenced Typography Reveals */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end my-auto py-8">
              <div className="lg:col-span-8 space-y-6">
                <h1 className="text-4xl sm:text-6xl lg:text-[66px] font-semibold tracking-tight leading-[1.03]">
                  <span className="block overflow-hidden">
                    <span data-motion="hero-line-1" className="inline-block">Turn any repository into a</span>
                  </span>
                  <span className="block overflow-hidden">
                    <span data-motion="hero-line-2" className="inline-block">
                      <span data-motion="hero-highlight" className={`font-serif italic text-[#a3e635] inline-block`}>
                        living, navigable system.
                      </span>
                    </span>
                  </span>
                </h1>

                <p data-motion="hero-para" className={`text-base sm:text-lg ${palette.textMuted} max-w-xl leading-relaxed`}>
                  ARCHON reads your code like a senior engineer —{' '}
                  <span className={`${palette.textPrimary} font-medium`}>
                    maps the architecture
                  </span>
                  , uncovers{' '}
                  <span className={`${palette.textPrimary} font-medium`}>
                    real dependencies
                  </span>
                  , and generates{' '}
                  <span className={`${palette.textPrimary} font-medium`}>
                    production-ready documentation
                  </span>{' '}
                  you can trust.
                </p>

                {/* Feature Labels and Descriptions (Accessible Spec) */}
                <div className="sr-only">
                  <h2>Key Capabilities</h2>
                  <ul>
                    <li><strong>System View</strong> — From code to architecture</li>
                    <li><strong>API Map</strong> — Discover &amp; understand</li>
                    <li><strong>Dependencies</strong> — Real, visual relationships</li>
                    <li><strong>Docs Engine</strong> — Structured, in Markdown</li>
                    <li><strong>Code Insights</strong> — Explain, trace, and explore</li>
                    <li><strong>Dev Workspace</strong> — All in one place</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =========================================================================
           PRODUCT PREVIEW SECTION (Matches Reference Image)
           ========================================================================= */}
        <div id="workbench" ref={workbenchRef} className="max-w-[1400px] mx-auto px-4 sm:px-8 pt-8 pb-20">
          {/* Eyebrow, Heading, and Subtitle */}
          <div data-motion="wb-header" className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
            <span className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#a3e635] inline-block mb-3 font-semibold">
              PRODUCT PREVIEW
            </span>
            <h2 className="text-3xl sm:text-5xl lg:text-[52px] font-serif font-normal text-[#e6ebe3] tracking-tight leading-[1.08] mb-3.5">
              See ARCHON in action
            </h2>
            <p className="text-sm sm:text-base text-[#8d9991] leading-relaxed max-w-xl mx-auto">
              An interactive look at how ARCHON turns a codebase into a clear, connected understanding.
            </p>
          </div>

          {/* Large Premium Application Window Preview */}
          <div data-motion="wb-window" className="relative rounded-[22px] border border-[#233829] bg-[#0c1410]/95 shadow-[0_0_60px_rgba(163,230,53,0.12)] backdrop-blur-2xl p-3 sm:p-5 overflow-hidden archon-interactive-panel">
            {/* Ambient Radial Glow in background of window */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[400px] bg-[#a3e635]/8 rounded-full blur-[140px] pointer-events-none" />

            {/* Window Traffic Lights Header */}
            <div className="flex items-center gap-2 px-3 pt-1 pb-4">
              <span className="w-3 h-3 rounded-full bg-[#ff5f56]" />
              <span className="w-3 h-3 rounded-full bg-[#ffbd2e]" />
              <span className="w-3 h-3 rounded-full bg-[#27c93f]" />
            </div>

            {/* Three-Part Application Layout */}
            <div className="relative z-10 flex flex-col lg:flex-row gap-3.5 items-stretch min-h-[580px]">
              {/* -------------------------------------------------------------
                 LEFT SIDEBAR
                 ------------------------------------------------------------- */}
              <div className="lg:w-60 rounded-xl bg-[#0d1611]/85 border border-[#1a2c20]/70 p-4 flex flex-col justify-between shrink-0">
                <div>
                  {/* ARCHON Logo & Wordmark */}
                  <div className="flex items-center gap-2.5 px-2 py-2 mb-6">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                      <path
                        d="M12 2L3 20H8.5L12 12.5L15.5 20H21L12 2Z"
                        stroke="#a3e635"
                        strokeWidth="2"
                        strokeLinejoin="miter"
                      />
                      <rect x="10.5" y="2" width="3" height="3" fill="#a3e635" />
                    </svg>
                    <span className="font-bold tracking-[0.16em] text-sm text-[#e6ebe3]">ARCHON</span>
                  </div>

                  {/* Sidebar Navigation Items */}
                  <div className="space-y-1.5 font-sans">
                    {/* System Universe (Active) */}
                    <div data-motion="wb-sidebar-item" className="px-3.5 py-2.5 rounded-xl bg-[#1a2b1f] border border-[#2d4d35] text-[#d6f48a] shadow-[0_0_15px_rgba(163,230,53,0.15)] flex items-center gap-3 text-xs font-medium cursor-pointer">
                      <Boxes className="w-4 h-4 text-[#a3e635]" />
                      <span>System Universe</span>
                    </div>

                    {/* Knowledge Wiki */}
                    <div
                      data-motion="wb-sidebar-item"
                      onClick={() => {
                        setCurrentView('dashboard');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-3.5 py-2.5 rounded-xl text-[#8d9991] hover:text-[#c7d0c8] hover:bg-[#111c15] flex items-center gap-3 text-xs font-medium cursor-pointer transition-colors"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>Knowledge Wiki</span>
                    </div>

                    {/* Execution Flow */}
                    <div
                      data-motion="wb-sidebar-item"
                      onClick={() => {
                        setCurrentView('dashboard');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-3.5 py-2.5 rounded-xl text-[#8d9991] hover:text-[#c7d0c8] hover:bg-[#111c15] flex items-center gap-3 text-xs font-medium cursor-pointer transition-colors"
                    >
                      <Route className="w-4 h-4" />
                      <span>Execution Flow</span>
                    </div>

                    {/* API Explorer */}
                    <div
                      data-motion="wb-sidebar-item"
                      onClick={() => {
                        setCurrentView('dashboard');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-3.5 py-2.5 rounded-xl text-[#8d9991] hover:text-[#c7d0c8] hover:bg-[#111c15] flex items-center gap-3 text-xs font-medium cursor-pointer transition-colors"
                    >
                      <Terminal className="w-4 h-4" />
                      <span>API Explorer</span>
                    </div>

                    {/* Ask ARCHON */}
                    <div
                      data-motion="wb-sidebar-item"
                      onClick={() => {
                        setCurrentView('dashboard');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="px-3.5 py-2.5 rounded-xl text-[#8d9991] hover:text-[#c7d0c8] hover:bg-[#111c15] flex items-center gap-3 text-xs font-medium cursor-pointer transition-colors"
                    >
                      <Search className="w-4 h-4" />
                      <span>Ask ARCHON</span>
                    </div>
                  </div>
                </div>

                {/* Bottom: My Workspace */}
                <div
                  onClick={() => {
                    setCurrentView('dashboard');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="pt-4 border-t border-[#1a2c20]/60 flex items-center justify-between px-2 text-xs font-medium text-[#c7d0c8] cursor-pointer hover:text-[#a3e635] transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Layers className="w-4 h-4 text-[#8d9991]" />
                    <span>My Workspace</span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-[#68756e]" />
                </div>
              </div>

              {/* -------------------------------------------------------------
                 CENTER — SYSTEM UNIVERSE VISUALIZATION
                 ------------------------------------------------------------- */}
              <div className="flex-1 rounded-xl bg-[#09110d]/90 border border-[#1a2c20]/70 p-5 sm:p-6 flex flex-col justify-between relative overflow-hidden min-h-[460px]">
                {/* Header */}
                <div className="flex items-start justify-between relative z-20 mb-4">
                  <div>
                    <h3 className="text-base sm:text-lg font-bold text-[#e6ebe3]">System Universe</h3>
                    <p className="text-xs text-[#8d9991] mt-0.5">
                      Application architecture and component relationships
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setCurrentView('dashboard');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-7 h-7 rounded-lg border border-[#1e3024] bg-[#0c1611] flex items-center justify-center text-[#8d9991] hover:text-[#a3e635] hover:border-[#a3e635]/40 transition-colors"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setCurrentView('dashboard');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="w-7 h-7 rounded-lg border border-[#1e3024] bg-[#0c1611] flex items-center justify-center text-[#8d9991] hover:text-[#a3e635] hover:border-[#a3e635]/40 transition-colors"
                    >
                      <MoreHorizontal className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Canvas Area with Nodes & Connected Lines */}
                <div className="relative flex-1 flex items-center justify-center min-h-[380px] w-full">
                  {/* Concentric Orbital Rings Background */}
                  <svg
                    className="absolute inset-0 w-full h-full pointer-events-none select-none"
                    viewBox="0 0 600 380"
                    preserveAspectRatio="xMidYMid meet"
                  >
                    <circle cx="300" cy="190" r="110" fill="none" stroke="#16271c" strokeWidth="1" strokeDasharray="4 4" />
                    <circle cx="300" cy="190" r="170" fill="none" stroke="#122017" strokeWidth="1" strokeDasharray="6 6" />

                    {/* Smooth Curved Connecting Lines */}
                    {/* Center (300, 190) to Auth Module (300, 68) */}
                    <line data-motion="wb-line" x1="300" y1="165" x2="300" y2="88" stroke="#a3e635" strokeOpacity="0.8" strokeWidth="1.5" />
                    <circle cx="300" cy="126" r="3.5" fill="#a3e635" className="animate-pulse" />

                    {/* Center (300, 190) to API Layer (120, 190) */}
                    <path
                      data-motion="wb-line"
                      d="M 235 190 C 180 190, 180 190, 175 190"
                      fill="none"
                      stroke="#a3e635"
                      strokeOpacity="0.8"
                      strokeWidth="1.5"
                    />
                    <circle cx="205" cy="190" r="3" fill="#a3e635" />

                    {/* Center (300, 190) to Data Layer (480, 190) */}
                    <path
                      data-motion="wb-line"
                      d="M 365 190 C 420 190, 420 190, 425 190"
                      fill="none"
                      stroke="#a3e635"
                      strokeOpacity="0.8"
                      strokeWidth="1.5"
                    />
                    <circle cx="395" cy="190" r="3" fill="#a3e635" />

                    {/* Center (300, 190) to Services (160, 310) */}
                    <path
                      data-motion="wb-line"
                      d="M 260 215 C 220 250, 190 280, 190 292"
                      fill="none"
                      stroke="#a3e635"
                      strokeOpacity="0.8"
                      strokeWidth="1.5"
                    />
                    <circle cx="220" cy="256" r="3" fill="#a3e635" />

                    {/* Center (300, 190) to Integrations (440, 310) */}
                    <path
                      data-motion="wb-line"
                      d="M 340 215 C 380 250, 410 280, 410 292"
                      fill="none"
                      stroke="#a3e635"
                      strokeOpacity="0.8"
                      strokeWidth="1.5"
                    />
                    <circle cx="380" cy="256" r="3" fill="#a3e635" />
                  </svg>

                  {/* DOM Nodes positioned to match the reference image */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    {/* CENTER: Application Core */}
                    <div data-motion="wb-core" className="absolute z-20 px-6 py-4 rounded-xl border-2 border-[#a3e635] bg-[#121f17] shadow-[0_0_35px_rgba(163,230,53,0.35)] flex flex-col items-center justify-center pointer-events-auto archon-core-pulse">
                      <Layers className="w-5 h-5 text-[#a3e635] mb-1.5" />
                      <span className="font-semibold text-xs sm:text-sm text-[#e6ebe3] tracking-wide">
                        Application Core
                      </span>
                    </div>

                    {/* TOP: Auth Module */}
                    <div data-motion="wb-node" className="absolute top-[8%] sm:top-[12%] z-20 px-4 py-2 rounded-xl border border-[#243a2b] bg-[#0d1712]/95 px-4 py-2 flex items-center gap-2 text-xs font-medium text-[#e6ebe3] shadow-md pointer-events-auto hover:border-[#a3e635]/50 transition-colors">
                      <Lock className="w-3.5 h-3.5 text-[#a3e635]" />
                      <span>Auth Module</span>
                    </div>

                    {/* LEFT: API Layer */}
                    <div data-motion="wb-node" className="absolute left-[3%] sm:left-[8%] z-20 px-4 py-2 rounded-xl border border-[#243a2b] bg-[#0d1712]/95 flex items-center gap-2 text-xs font-medium text-[#e6ebe3] shadow-md pointer-events-auto hover:border-[#a3e635]/50 transition-colors">
                      <Code2 className="w-3.5 h-3.5 text-[#a3e635]" />
                      <span>API Layer</span>
                    </div>

                    {/* RIGHT: Data Layer */}
                    <div data-motion="wb-node" className="absolute right-[3%] sm:right-[8%] z-20 px-4 py-2 rounded-xl border border-[#243a2b] bg-[#0d1712]/95 flex items-center gap-2 text-xs font-medium text-[#e6ebe3] shadow-md pointer-events-auto hover:border-[#a3e635]/50 transition-colors">
                      <Database className="w-3.5 h-3.5 text-[#a3e635]" />
                      <span>Data Layer</span>
                    </div>

                    {/* BOTTOM-LEFT: Services */}
                    <div data-motion="wb-node" className="absolute bottom-[8%] sm:bottom-[12%] left-[12%] sm:left-[20%] z-20 px-4 py-2 rounded-xl border border-[#243a2b] bg-[#0d1712]/95 flex items-center gap-2 text-xs font-medium text-[#e6ebe3] shadow-md pointer-events-auto hover:border-[#a3e635]/50 transition-colors">
                      <Cpu className="w-3.5 h-3.5 text-[#a3e635]" />
                      <span>Services</span>
                    </div>

                    {/* BOTTOM-RIGHT: Integrations */}
                    <div data-motion="wb-node" className="absolute bottom-[8%] sm:bottom-[12%] right-[12%] sm:right-[20%] z-20 px-4 py-2 rounded-xl border border-[#243a2b] bg-[#0d1712]/95 flex items-center gap-2 text-xs font-medium text-[#e6ebe3] shadow-md pointer-events-auto hover:border-[#a3e635]/50 transition-colors">
                      <Boxes className="w-3.5 h-3.5 text-[#a3e635]" />
                      <span>Integrations</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* -------------------------------------------------------------
                 RIGHT PANEL — DOCUMENTATION & INSPECTION
                 ------------------------------------------------------------- */}
              <div data-motion="wb-right-panel" className="lg:w-80 rounded-xl bg-[#0d1611]/85 border border-[#1a2c20]/70 p-5 flex flex-col justify-between shrink-0">
                <div>
                  {/* Top Tab Bar */}
                  <div className="p-1 rounded-xl bg-[#08100c] border border-[#1b2b22] flex items-center gap-1 mb-6">
                    <button className="flex-1 py-1.5 px-2 rounded-lg bg-[#18281e] border border-[#2d4d35] text-[#d6f48a] font-medium text-xs flex items-center justify-center gap-1.5 shadow-[0_0_10px_rgba(163,230,53,0.15)]">
                      <FileText className="w-3.5 h-3.5 text-[#a3e635]" />
                      <span>Documentation</span>
                    </button>
                    <button className="flex-1 py-1.5 px-2 rounded-lg text-[#8d9991] hover:text-[#c7d0c8] font-medium text-xs flex items-center justify-center gap-1.5 transition-colors">
                      <Folder className="w-3.5 h-3.5" />
                      <span>Modules</span>
                    </button>
                    <button className="flex-1 py-1.5 px-2 rounded-lg text-[#8d9991] hover:text-[#c7d0c8] font-medium text-xs flex items-center justify-center gap-1.5 transition-colors">
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Source</span>
                    </button>
                  </div>

                  {/* Architecture Overview Title & Prose */}
                  <div className="mb-6">
                    <h4 className="text-base font-bold text-[#e6ebe3] mb-1.5">Architecture Overview</h4>
                    <p className="text-xs text-[#8d9991] leading-relaxed">
                      A high-level view of the application's structure, core modules, and how they interact.
                    </p>
                  </div>

                  {/* 4 Accordion / List Rows */}
                  <div className="space-y-2.5">
                    {[
                      { title: 'System Architecture', icon: Layers },
                      { title: 'Core Modules', icon: Boxes },
                      { title: 'Data Flow', icon: Route },
                      { title: 'Key Dependencies', icon: Link2 },
                    ].map((row) => {
                      const Icon = row.icon;
                      return (
                        <div
                          key={row.title}
                          data-motion="wb-accordion-row"
                          className="p-3.5 rounded-xl border border-[#1b2b22] bg-[#09110d] flex items-center justify-between text-xs font-medium text-[#c7d0c8] hover:border-[#2a422e] hover:bg-[#0d1611] transition-[border-color,background-color] cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <Icon className="w-4 h-4 text-[#a3e635]" />
                            <span>{row.title}</span>
                          </div>
                          <ChevronDown className="w-3.5 h-3.5 text-[#68756e]" />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
         SECTION 3 — TECHNOLOGY ECOSYSTEM STRIP (Reference Section 1)
         ========================================================================= */}
      <section className="relative py-16 border-b border-[#1b2b22]/70 overflow-hidden bg-gradient-to-b from-[#080c0a] via-[#0b110e] to-[#080c0a]">
        {/* Subtle Wave Particle Background Effect */}
        <div className="absolute inset-0 pointer-events-none opacity-20">
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" viewBox="0 0 1440 180">
            <path d="M0,90 C320,160 520,20 840,110 C1160,180 1320,40 1440,90" fill="none" stroke="#a3e635" strokeWidth="0.8" strokeDasharray="3 4" opacity="0.4" />
            <path d="M0,70 C280,30 640,150 980,60 C1240,0 1380,120 1440,70" fill="none" stroke="#22c55e" strokeWidth="0.6" opacity="0.3" />
          </svg>
        </div>

        <div data-motion="ecosystem" className="max-w-[1400px] mx-auto px-4 sm:px-8 relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div data-motion="eco-header">
            <div className="flex items-center gap-2.5 mb-2">
              <span className="font-mono text-[11px] font-semibold tracking-[0.16em] uppercase text-[#a3e635]">
                TRUSTED TECHNOLOGY ECOSYSTEM
              </span>
              <span className="h-[1px] w-8 bg-[#a3e635]/50 inline-block" />
            </div>
            <h2 className="text-3xl sm:text-4xl lg:text-[40px] font-serif font-normal text-[#e6ebe3] tracking-tight">
              Built for modern codebases.
            </h2>
          </div>

          {/* Technology Badges Row matching reference */}
          <div className="flex flex-wrap items-center gap-3">
            {[
              {
                name: 'GitHub',
                icon: (
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
                  </svg>
                ),
              },
              {
                name: 'Python',
                icon: (
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <path d="M11.914 0C5.82 0 6.2 2.656 6.2 2.656l.006 2.75h5.814v.825H3.88S0 5.78 0 11.895c0 6.113 3.385 5.918 3.385 5.918h2.02v-2.836s-.11-3.387 3.332-3.387h5.758s3.223.051 3.223-3.117V3.117S18.176 0 11.914 0zm-3.11 1.83a1.05 1.05 0 110 2.1 1.05 1.05 0 010-2.1zm3.282 22.17c6.094 0 5.714-2.656 5.714-2.656l-.006-2.75h-5.814v-.825h8.14s3.88.451 3.88-5.664c0-6.113-3.385-5.918-3.385-5.918h-2.02v2.836s.11 3.387-3.332 3.387H9.513s-3.223-.051-3.223 3.117v5.356s-.456 3.117 5.805 3.117zm3.11-1.83a1.05 1.05 0 110-2.1 1.05 1.05 0 010 2.1z" />
                  </svg>
                ),
              },
              {
                name: 'FastAPI',
                icon: (
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <path d="M12 0C5.373 0 0 5.373 0 12c0 6.627 5.373 12 12 12s12-5.373 12-12C24 5.373 18.627 0 12 0zm-.75 4.5h3.75l-4.5 7.5h3.75l-6 7.5 1.5-6H6.75l4.5-9z" />
                  </svg>
                ),
              },
              {
                name: 'React',
                icon: (
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <ellipse cx="12" cy="12" rx="10" ry="4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                  </svg>
                ),
              },
              {
                name: 'Docker',
                icon: (
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                    <path d="M13.983 11.078h2.119a.186.186 0 00.186-.185V9.006a.186.186 0 00-.186-.186h-2.119a.186.186 0 00-.185.186v1.887c0 .102.083.185.185.185m-2.954-5.43h2.118a.186.186 0 00.186-.186V3.576a.186.186 0 00-.186-.186h-2.118a.186.186 0 00-.186.186v1.886c0 .102.083.186.186.186m0 2.716h2.118a.186.186 0 00.186-.186V6.292a.186.186 0 00-.186-.186h-2.118a.186.186 0 00-.186.186v1.886c0 .102.083.186.186.186m-2.953 0h2.118a.186.186 0 00.186-.186V6.292a.186.186 0 00-.186-.186H8.076a.186.186 0 00-.186.186v1.886c0 .102.083.186.186.186m-2.954 0h2.119a.186.186 0 00.185-.186V6.292a.186.186 0 00-.185-.186H5.122a.186.186 0 00-.185.186v1.886c0 .102.083.186.185.186m16.969 5.367c-.203-.133-1.97-.972-4.085-.295-.31-.97-1.026-1.572-1.846-1.874l-.248-.093H2.036a.186.186 0 00-.186.185v5.176c0 2.766 2.247 5.012 5.012 5.012h9.544c4.12 0 7.46-3.34 7.46-7.46 0-.256-.026-.447-.07-.651" />
                  </svg>
                ),
              },
            ].map((tech) => (
              <div
                key={tech.name}
                data-motion="eco-badge"
                className="rounded-full border border-[#1b2b22] bg-[#0c120f]/90 px-5 py-2.5 flex items-center gap-2.5 backdrop-blur-sm text-sm font-medium text-[#c7d0c8] hover:border-[#a3e635]/60 hover:text-[#e6ebe3] hover:shadow-[0_0_15px_rgba(163,230,53,0.15)] transition-[border-color,color,box-shadow,transform] duration-200 select-none group hover:-translate-y-0.5"
              >
                <span className="text-[#a3e635] group-hover:scale-110 transition-transform">{tech.icon}</span>
                <span>{tech.name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
         SECTION 4 — CORE CAPABILITIES (Exact Reference Visual Replication)
         ========================================================================= */}
      <section id="capabilities" className="py-24 sm:py-32 border-b border-[#1b2b22]/70 relative bg-[#060a08] overflow-hidden">
        {/* Ambient background curves & glowing atmosphere */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {/* Subtle green ambient glows */}
          <div className="absolute top-1/4 right-1/4 w-[650px] h-[350px] bg-[radial-gradient(ellipse_at_center,_rgba(163,230,53,0.12)_0%,_rgba(163,230,53,0.02)_50%,_transparent_75%)] blur-[80px]" />
          <div className="absolute bottom-10 left-10 w-[500px] h-[300px] bg-[radial-gradient(ellipse_at_center,_rgba(163,230,53,0.08)_0%,_transparent_70%)] blur-[90px]" />

          {/* Sweeping ambient background wave curves */}
          <svg className="absolute inset-0 w-full h-full opacity-30" viewBox="0 0 1440 900" fill="none" preserveAspectRatio="none">
            <path
              d="M -100 350 C 300 120, 850 480, 1540 220"
              stroke="#a3e635"
              strokeOpacity="0.14"
              strokeWidth="1.2"
            />
            <path
              d="M -50 580 C 420 320, 950 680, 1500 420"
              stroke="#a3e635"
              strokeOpacity="0.08"
              strokeWidth="1"
            />
            <path
              d="M 200 80 C 600 350, 1050 200, 1450 120"
              stroke="#a3e635"
              strokeOpacity="0.09"
              strokeWidth="1"
            />
          </svg>
        </div>

        <div className="max-w-[1400px] mx-auto px-4 sm:px-8 space-y-6 relative z-10">
          {/* =================================================================
             ROW 1: Left Intro Column + Right System Universe Feature Card
             ================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Left Introduction Column (5 cols) */}
            <div data-motion="cap-intro" className="lg:col-span-5 flex flex-col justify-between py-2 sm:py-3">
              <div>
                {/* Eyebrow */}
                <div className="flex items-center gap-2.5 mb-3.5">
                  <span className="font-mono text-[11px] font-semibold tracking-[0.2em] uppercase text-[#a3e635]">
                    CORE CAPABILITIES
                  </span>
                  <span className="h-[1px] w-8 bg-[#a3e635]/50 inline-block" />
                </div>

                {/* Headline matching reference line breaks */}
                <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-serif font-normal text-[#e6ebe3] tracking-tight leading-[1.14] mb-4">
                  A complete intelligence<br />
                  layer for <span className="italic text-[#a3e635]">your repository.</span>
                </h2>

                {/* Description */}
                <p className="text-sm sm:text-base text-[#8d9991] leading-relaxed max-w-md mb-8">
                  Analyze, understand, and document any codebase with a suite of connected tools — from architecture to APIs.
                </p>
              </div>

              {/* CTA Button */}
              <div>
                <button
                  onClick={() => {
                    setCurrentView('dashboard');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="px-6 py-3 bg-[#a3e635] text-[#080c0a] font-sans text-xs font-semibold rounded-full inline-flex items-center gap-2 shadow-[0_0_20px_rgba(163,230,53,0.3)] hover:bg-[#bbf451] transition-all hover:scale-[1.02] archon-button-glow"
                >
                  <span>Explore all features</span>
                  <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
                </button>
              </div>
            </div>

            {/* Right System Universe Feature Card (7 cols) */}
            <div
              data-motion="cap-panel"
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="lg:col-span-7 rounded-2xl border border-[#1b2b22] bg-[#0c1410]/90 p-6 sm:p-7 backdrop-blur-md cursor-pointer hover:border-[#a3e635]/50 hover:shadow-[0_0_30px_rgba(163,230,53,0.12)] transition-[border-color,box-shadow,transform] duration-200 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center overflow-hidden relative group archon-interactive-panel"
            >
              {/* Corner ambient glow */}
              <div className="absolute top-0 right-0 w-64 h-64 bg-gradient-to-bl from-[#a3e635]/10 to-transparent rounded-bl-full pointer-events-none opacity-50" />

              {/* Left inside card: Title & Info */}
              <div className="sm:col-span-5 flex flex-col justify-center relative z-10">
                <div className="text-[#a3e635] mb-4">
                  {/* Isometric 3D Hexagon/Cluster icon matching reference */}
                  <svg width="32" height="32" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M16 2L28 8.5V21.5L16 28L4 21.5V8.5L16 2Z" stroke="#a3e635" strokeWidth="1.5" strokeLinejoin="round" />
                    <path d="M16 2V28" stroke="#a3e635" strokeWidth="1.5" strokeOpacity="0.4" />
                    <path d="M4 8.5L28 21.5" stroke="#a3e635" strokeWidth="1.5" strokeOpacity="0.4" />
                    <path d="M28 8.5L4 21.5" stroke="#a3e635" strokeWidth="1.5" strokeOpacity="0.4" />
                    <circle cx="16" cy="15" r="3.5" fill="#a3e635" />
                  </svg>
                </div>
                <h3 className="text-xl sm:text-2xl font-serif text-[#e6ebe3] mb-2 font-normal">
                  System Universe
                </h3>
                <p className="text-xs text-[#8d9991] leading-relaxed">
                  Visualize your codebase as a living architecture.
                </p>
              </div>

              {/* Right inside card: Architecture Graph Diagram */}
              <div className="sm:col-span-7 relative flex items-center justify-center min-h-[230px]">
                {/* SVG background rings & connecting bezier paths */}
                <svg className="absolute inset-0 w-full h-full pointer-events-none select-none" viewBox="0 0 340 230" preserveAspectRatio="xMidYMid meet">
                  {/* Subtle Concentric Radar Rings */}
                  <circle cx="170" cy="120" r="50" stroke="#a3e635" strokeOpacity="0.1" strokeWidth="1" strokeDasharray="3 3" fill="none" />
                  <circle cx="170" cy="120" r="90" stroke="#a3e635" strokeOpacity="0.06" strokeWidth="1" strokeDasharray="4 4" fill="none" />

                  {/* Top line to Auth Module */}
                  <path data-motion="cap-sys-line" d="M 170 95 C 170 75, 170 55, 170 38" fill="none" stroke="#a3e635" strokeOpacity="0.8" strokeWidth="1.5" />
                  <circle cx="170" cy="66" r="2.5" fill="#a3e635" />

                  {/* Left curved line to API Layer */}
                  <path data-motion="cap-sys-line" d="M 125 120 C 95 120, 85 110, 72 105" fill="none" stroke="#a3e635" strokeOpacity="0.8" strokeWidth="1.5" />
                  <circle cx="98" cy="115" r="2.5" fill="#a3e635" />

                  {/* Right curved line to Data Layer */}
                  <path data-motion="cap-sys-line" d="M 215 120 C 245 120, 255 110, 268 105" fill="none" stroke="#a3e635" strokeOpacity="0.8" strokeWidth="1.5" />
                  <circle cx="242" cy="115" r="2.5" fill="#a3e635" />

                  {/* Bottom-left line to Services */}
                  <path data-motion="cap-sys-line" d="M 145 138 C 120 160, 105 175, 96 182" fill="none" stroke="#a3e635" strokeOpacity="0.8" strokeWidth="1.5" />
                  <circle cx="120" cy="160" r="2.5" fill="#a3e635" />

                  {/* Bottom-right line to Integrations */}
                  <path data-motion="cap-sys-line" d="M 195 138 C 220 160, 235 175, 244 182" fill="none" stroke="#a3e635" strokeOpacity="0.8" strokeWidth="1.5" />
                  <circle cx="220" cy="160" r="2.5" fill="#a3e635" />
                </svg>

                {/* DOM Nodes matching the reference */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  {/* Center: Application Core */}
                  <div className="absolute z-20 px-3.5 py-2 rounded-xl border border-[#a3e635] bg-[#101b15] shadow-[0_0_24px_rgba(163,230,53,0.35)] flex flex-col items-center justify-center pointer-events-auto archon-core-pulse">
                    <Layers className="w-3.5 h-3.5 text-[#a3e635] mb-0.5" />
                    <span className="font-semibold text-[10px] text-[#e6ebe3]">Application Core</span>
                  </div>

                  {/* Top: Auth Module */}
                  <div className="absolute top-[8px] z-20 px-2.5 py-1 rounded-lg border border-[#243a2b] bg-[#0c1410] flex items-center gap-1.5 text-[10px] font-medium text-[#e6ebe3] pointer-events-auto shadow-sm">
                    <Lock className="w-3 h-3 text-[#a3e635]" />
                    <span>Auth Module</span>
                  </div>

                  {/* Left: API Layer */}
                  <div className="absolute left-[6px] top-[95px] z-20 px-2.5 py-1 rounded-lg border border-[#243a2b] bg-[#0c1410] flex items-center gap-1.5 text-[10px] font-medium text-[#e6ebe3] pointer-events-auto shadow-sm">
                    <span className="text-[#a3e635] font-mono text-[10px]">&lt;/&gt;</span>
                    <span>API Layer</span>
                  </div>

                  {/* Right: Data Layer */}
                  <div className="absolute right-[6px] top-[95px] z-20 px-2.5 py-1 rounded-lg border border-[#243a2b] bg-[#0c1410] flex items-center gap-1.5 text-[10px] font-medium text-[#e6ebe3] pointer-events-auto shadow-sm">
                    <Database className="w-3 h-3 text-[#a3e635]" />
                    <span>Data Layer</span>
                  </div>

                  {/* Bottom-left: Services */}
                  <div className="absolute bottom-[6px] left-[28px] z-20 px-2.5 py-1 rounded-lg border border-[#243a2b] bg-[#0c1410] flex items-center gap-1.5 text-[10px] font-medium text-[#e6ebe3] pointer-events-auto shadow-sm">
                    <Settings className="w-3 h-3 text-[#a3e635]" />
                    <span>Services</span>
                  </div>

                  {/* Bottom-right: Integrations */}
                  <div className="absolute bottom-[6px] right-[28px] z-20 px-2.5 py-1 rounded-lg border border-[#243a2b] bg-[#0c1410] flex items-center gap-1.5 text-[10px] font-medium text-[#e6ebe3] pointer-events-auto shadow-sm">
                    <Puzzle className="w-3 h-3 text-[#a3e635]" />
                    <span>Integrations</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* =================================================================
             ROW 2: Modular Explorer (5 cols) + Source Intelligence (7 cols)
             ================================================================= */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Modular Explorer (5 cols) */}
            <div
              data-motion="cap-panel"
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="lg:col-span-5 rounded-2xl border border-[#1b2b22] bg-[#0c1410]/90 p-6 sm:p-7 backdrop-blur-md cursor-pointer hover:border-[#a3e635]/50 hover:shadow-[0_0_30px_rgba(163,230,53,0.1)] transition-all duration-300 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center overflow-hidden archon-interactive-panel"
            >
              <div className="sm:col-span-5 flex flex-col justify-center">
                <div className="text-[#a3e635] mb-4">
                  <Layers className="w-6 h-6 stroke-[1.8]" />
                </div>
                <h3 className="text-xl sm:text-2xl font-serif text-[#e6ebe3] mb-2 font-normal">
                  Modular Explorer
                </h3>
                <p className="text-xs text-[#8d9991] leading-relaxed">
                  Explore modules, their roles and dependencies.
                </p>
              </div>

              <div className="sm:col-span-7 rounded-xl border border-[#1b2b22] bg-[#070b09] p-4 font-mono text-xs shadow-inner">
                <div className="space-y-1.5">
                  <div data-motion="cap-tree-row" className="flex items-center gap-2 text-[#c7d0c8]">
                    <span className="text-[10px] text-[#8d9991]">⌄</span>
                    <Folder className="w-3.5 h-3.5 text-[#a3e635]" />
                    <span className="font-semibold text-[#e6ebe3]">src</span>
                  </div>
                  <div className="pl-4 space-y-1.5">
                    <div data-motion="cap-tree-row" className="flex items-center gap-2 text-[#c7d0c8]">
                      <span className="text-[10px] text-[#8d9991]">⌄</span>
                      <Folder className="w-3.5 h-3.5 text-[#8d9991]" />
                      <span>core</span>
                    </div>
                    <div className="pl-4 space-y-1">
                      {/* Highlighted active item: auth */}
                      <div data-motion="cap-tree-row" className="px-2.5 py-1 rounded-lg bg-[#16271c] border border-[#2b4b32] text-[#d6f48a] font-medium flex items-center gap-2 shadow-sm">
                        <Folder className="w-3 h-3 text-[#a3e635]" />
                        <span>auth</span>
                      </div>
                      <div data-motion="cap-tree-row" className="px-2 py-0.5 text-[#8d9991] flex items-center gap-2 hover:text-[#c7d0c8]">
                        <Folder className="w-3 h-3 text-[#58665e]" />
                        <span>api</span>
                      </div>
                      <div data-motion="cap-tree-row" className="px-2 py-0.5 text-[#8d9991] flex items-center gap-2 hover:text-[#c7d0c8]">
                        <Folder className="w-3 h-3 text-[#58665e]" />
                        <span>services</span>
                      </div>
                      <div data-motion="cap-tree-row" className="px-2 py-0.5 text-[#8d9991] flex items-center gap-2 hover:text-[#c7d0c8]">
                        <Folder className="w-3 h-3 text-[#58665e]" />
                        <span>utils</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Source Intelligence (7 cols) */}
            <div
              data-motion="cap-panel"
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="lg:col-span-7 rounded-2xl border border-[#1b2b22] bg-[#0c1410]/90 p-6 sm:p-7 backdrop-blur-md cursor-pointer hover:border-[#a3e635]/50 hover:shadow-[0_0_30px_rgba(163,230,53,0.1)] transition-all duration-300 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center overflow-hidden archon-interactive-panel"
            >
              <div className="sm:col-span-5 flex flex-col justify-center">
                <div className="text-[#a3e635] mb-4">
                  <span className="font-mono text-xl font-bold">&lt;/&gt;</span>
                </div>
                <h3 className="text-xl sm:text-2xl font-serif text-[#e6ebe3] mb-2 font-normal">
                  Source Intelligence
                </h3>
                <p className="text-xs text-[#8d9991] leading-relaxed">
                  Deep, context-aware analysis of any file.
                </p>
              </div>

              <div className="sm:col-span-7 rounded-xl border border-[#1b2b22] bg-[#070b09] overflow-hidden font-mono text-xs shadow-inner">
                {/* Editor Tab */}
                <div className="px-3 py-1.5 border-b border-[#1b2b22] bg-[#0a110d] flex items-center gap-2">
                  <div className="px-2.5 py-0.5 rounded bg-[#101b15] border border-[#233529] text-[11px] text-[#e6ebe3] flex items-center gap-2">
                    <FileCode className="w-3 h-3 text-[#a3e635]" />
                    <span>auth.ts</span>
                    <span className="text-[#68756e] text-[9px] hover:text-[#e6ebe3]">✕</span>
                  </div>
                </div>

                {/* Code View with Line Numbers matching reference */}
                <div className="p-3.5 space-y-1 text-[11px] leading-relaxed">
                  <div data-motion="cap-code-line" className="flex gap-3 text-[#68756e]">
                    <span className="select-none w-3 text-right">1</span>
                    <span className="text-[#c7d0c8]">
                      <span className="text-[#a3e635]">export async function</span> <span className="text-[#e6ebe3] font-semibold">login</span>(
                    </span>
                  </div>
                  <div data-motion="cap-code-line" className="flex gap-3 text-[#68756e]">
                    <span className="select-none w-3 text-right">2</span>
                    <span className="pl-4 text-[#8d9991]">email: <span className="text-[#7dd3fc]">string</span>,</span>
                  </div>
                  <div data-motion="cap-code-line" className="flex gap-3 text-[#68756e]">
                    <span className="select-none w-3 text-right">3</span>
                    <span className="pl-4 text-[#8d9991]">password: <span className="text-[#7dd3fc]">string</span></span>
                  </div>
                  <div data-motion="cap-code-line" className="flex gap-3 text-[#68756e]">
                    <span className="select-none w-3 text-right">4</span>
                    <span className="text-[#c7d0c8]">) &#123;</span>
                  </div>
                  <div data-motion="cap-code-line" className="flex gap-3 text-[#68756e]">
                    <span className="select-none w-3 text-right">5</span>
                    <span className="pl-4 text-[#c7d0c8]">
                      <span className="text-[#a3e635]">return</span> auth.signIn(email, ...
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* =================================================================
             ROW 3: Execution Flow (4 cols) + API Explorer (4 cols) + Knowledge Wiki (4 cols)
             ================================================================= */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-stretch">
            {/* Execution Flow */}
            <div
              data-motion="cap-panel"
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="rounded-2xl border border-[#1b2b22] bg-[#0c1410]/90 p-6 sm:p-7 backdrop-blur-md cursor-pointer hover:border-[#a3e635]/50 hover:shadow-[0_0_30px_rgba(163,230,53,0.1)] transition-all duration-300 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center overflow-hidden archon-interactive-panel"
            >
              <div className="sm:col-span-5 flex flex-col justify-center">
                <div className="text-[#a3e635] mb-4">
                  <Route className="w-6 h-6 stroke-[1.8]" />
                </div>
                <h3 className="text-xl font-serif text-[#e6ebe3] mb-2 font-normal">
                  Execution Flow
                </h3>
                <p className="text-xs text-[#8d9991] leading-relaxed">
                  Follow how your application executes, step by step.
                </p>
              </div>

              <div className="sm:col-span-7 flex flex-col items-center space-y-1 font-mono text-[11px]">
                {/* Step 1 */}
                <div data-motion="cap-flow-step" className="w-full px-3 py-1.5 rounded-lg border border-[#1b2b22] bg-[#09110d] flex items-center gap-2.5 text-[#e6ebe3]">
                  <span className="text-[10px] text-[#a3e635]">▷</span>
                  <span className="font-sans font-medium text-xs">HTTP Request</span>
                </div>
                <div data-motion="cap-flow-step" className="text-[#a3e635] text-xs leading-none archon-arrow-pulse">↓</div>

                {/* Step 2 */}
                <div data-motion="cap-flow-step" className="w-full px-3 py-1.5 rounded-lg border border-[#1b2b22] bg-[#09110d] flex items-center gap-2.5 text-[#e6ebe3]">
                  <span className="text-[#a3e635] font-mono text-[10px]">&lt;/&gt;</span>
                  <span className="font-sans font-medium text-xs">Authenticate</span>
                </div>
                <div data-motion="cap-flow-step" className="text-[#a3e635] text-xs leading-none archon-arrow-pulse">↓</div>

                {/* Step 3 */}
                <div data-motion="cap-flow-step" className="w-full px-3 py-1.5 rounded-lg border border-[#1b2b22] bg-[#09110d] flex items-center gap-2.5 text-[#e6ebe3]">
                  <Database className="w-3.5 h-3.5 text-[#a3e635]" />
                  <span className="font-sans font-medium text-xs">Fetch User</span>
                </div>
                <div data-motion="cap-flow-step" className="text-[#a3e635] text-xs leading-none archon-arrow-pulse">↓</div>

                {/* Step 4 */}
                <div data-motion="cap-flow-step" className="w-full px-3 py-1.5 rounded-lg border border-[#243a2b] bg-[#111e15] flex items-center gap-2.5 text-[#d6f48a]">
                  <Check className="w-3.5 h-3.5 text-[#a3e635]" />
                  <span className="font-sans font-medium text-xs">Response</span>
                </div>
              </div>
            </div>

            {/* API Explorer */}
            <div
              data-motion="cap-panel"
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="rounded-2xl border border-[#1b2b22] bg-[#0c1410]/90 p-6 sm:p-7 backdrop-blur-md cursor-pointer hover:border-[#a3e635]/50 hover:shadow-[0_0_30px_rgba(163,230,53,0.1)] transition-all duration-300 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center overflow-hidden archon-interactive-panel"
            >
              <div className="sm:col-span-5 flex flex-col justify-center">
                <div className="text-[#a3e635] mb-4">
                  <Boxes className="w-6 h-6 stroke-[1.8]" />
                </div>
                <h3 className="text-xl font-serif text-[#e6ebe3] mb-2 font-normal">
                  API Explorer
                </h3>
                <p className="text-xs text-[#8d9991] leading-relaxed">
                  Discover, test, and understand all APIs.
                </p>
              </div>

              <div className="sm:col-span-7 rounded-xl border border-[#1b2b22] bg-[#070b09] p-3 font-mono text-xs shadow-inner">
                {/* Method & Route */}
                <div className="flex items-center gap-2 pb-2 mb-2 border-b border-[#1b2b22]">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#18281d] text-[#a3e635] border border-[#2d4734]">
                    GET
                  </span>
                  <span className="text-[11px] text-[#e6ebe3] truncate">/api/users/&#123;id&#125;</span>
                </div>

                {/* Tabs: Request | Response */}
                <div className="flex items-center gap-2 mb-2 text-[10px]">
                  <span className="text-[#68756e]">Request</span>
                  <span className="px-2 py-0.5 rounded bg-[#162319] text-[#d6f48a] border border-[#283e2e] font-semibold">
                    Response
                  </span>
                </div>

                {/* JSON Preview */}
                <div className="text-[11px] leading-relaxed text-[#8d9991] space-y-0.5">
                  <div>&#123;</div>
                  <div className="pl-3">
                    <span className="text-[#a3e635]">"id"</span>: <span className="text-[#c7d0c8]">"usr_01"</span>,
                  </div>
                  <div className="pl-3">
                    <span className="text-[#a3e635]">"name"</span>: <span className="text-[#c7d0c8]">"Shiva"</span>,
                  </div>
                  <div className="pl-3">
                    <span className="text-[#a3e635]">"role"</span>: <span className="text-[#c7d0c8]">"admin"</span>
                  </div>
                  <div>&#125;</div>
                </div>
              </div>
            </div>

            {/* Knowledge Wiki */}
            <div
              data-motion="cap-panel"
              onClick={() => {
                setCurrentView('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="rounded-2xl border border-[#1b2b22] bg-[#0c1410]/90 p-6 sm:p-7 backdrop-blur-md cursor-pointer hover:border-[#a3e635]/50 hover:shadow-[0_0_30px_rgba(163,230,53,0.1)] transition-all duration-300 grid grid-cols-1 sm:grid-cols-12 gap-5 items-center overflow-hidden archon-interactive-panel"
            >
              <div className="sm:col-span-5 flex flex-col justify-center">
                <div className="text-[#a3e635] mb-4">
                  <BookOpen className="w-6 h-6 stroke-[1.8]" />
                </div>
                <h3 className="text-xl font-serif text-[#e6ebe3] mb-2 font-normal">
                  Knowledge Wiki
                </h3>
                <p className="text-xs text-[#8d9991] leading-relaxed">
                  Auto-generated, structured documentation.
                </p>
              </div>

              <div className="sm:col-span-7 space-y-1.5 font-sans">
                {[
                  { title: 'Architecture Overview', active: true },
                  { title: 'Core Modules', active: false },
                  { title: 'API Reference', active: false },
                  { title: 'Data Flow', active: false },
                ].map((doc) => (
                  <div
                    key={doc.title}
                    data-motion="cap-wiki-row"
                    className={`px-3 py-1.5 rounded-lg border flex items-center gap-2.5 text-xs transition-colors ${
                      doc.active
                        ? 'bg-[#18281d] border-[#2d4734] text-[#d6f48a] font-medium shadow-sm'
                        : 'bg-[#09110d] border-[#1b2b22] text-[#c7d0c8] hover:border-[#233529]'
                    }`}
                  >
                    <FileText className={`w-3.5 h-3.5 ${doc.active ? 'text-[#a3e635]' : 'text-[#8d9991]'}`} />
                    <span>{doc.title}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
         SECTION 5 — ARCHITECTURE INTELLIGENCE (Reference Section 3)
         ========================================================================= */}
      <section id="architecture" className="py-24 border-b border-[#1b2b22]/70 relative bg-gradient-to-b from-[#080c0a] via-[#09110d] to-[#080c0a] overflow-hidden">
        {/* Flowing Wave Lines in Background */}
        <div className="absolute inset-0 pointer-events-none opacity-20">
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" viewBox="0 0 1440 600">
            <path d="M-100,300 C300,500 700,100 1100,450 C1300,600 1500,200 1600,300" fill="none" stroke="#a3e635" strokeWidth="0.8" opacity="0.4" />
            <path d="M-100,200 C400,100 800,500 1200,250 C1400,150 1500,400 1600,200" fill="none" stroke="#22c55e" strokeWidth="0.5" strokeDasharray="4 6" opacity="0.3" />
          </svg>
        </div>

        <div className="max-w-[1400px] mx-auto px-4 sm:px-8 relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left: 3D Stack Architecture Illustration matching Reference */}
          <div className="lg:col-span-7 flex justify-center items-center relative py-8">
            <div className="w-full max-w-[560px] aspect-[1.12/1] relative flex items-center justify-center">
              {/* Concentric Orbital Rings */}
              <div data-motion="arch-orbit" className="absolute inset-2 rounded-full border border-dashed border-[#a3e635]/20 animate-[spin_70s_linear_infinite]" />
              <div data-motion="arch-orbit" className="absolute inset-16 rounded-full border border-dashed border-[#a3e635]/25 animate-[spin_45s_linear_infinite_reverse]" />
              <div data-motion="arch-orbit" className="absolute inset-28 rounded-full border border-[#22c55e]/30 shadow-[0_0_40px_rgba(163,230,53,0.12)]" />

              {/* Central Glowing Stack (Reference Image SVG) */}
              <div className="relative z-10 flex flex-col items-center justify-center">
                <svg width="240" height="220" viewBox="0 0 240 220" fill="none" className="drop-shadow-[0_0_40px_rgba(163,230,53,0.45)]">
                  {/* Bottom Tier */}
                  <g data-motion="arch-tier" transform="translate(20, 95)">
                    <polygon points="100,0 200,45 100,90 0,45" fill="#0d1813" stroke="#a3e635" strokeWidth="1.2" />
                    <polygon points="0,45 100,90 100,106 0,61" fill="#060c09" stroke="#a3e635" strokeWidth="0.8" opacity="0.7" />
                    <polygon points="100,90 200,45 200,61 100,106" fill="#09130e" stroke="#a3e635" strokeWidth="0.8" opacity="0.7" />
                  </g>
                  {/* Middle Tier with glowing edge */}
                  <g data-motion="arch-tier" transform="translate(20, 58)">
                    <polygon points="100,0 200,45 100,90 0,45" fill="#102018" stroke="#a3e635" strokeWidth="1.6" />
                    <polygon points="0,45 100,90 100,106 0,61" fill="#08100c" stroke="#a3e635" strokeWidth="0.8" opacity="0.8" />
                    <polygon points="100,90 200,45 200,61 100,106" fill="#0c1711" stroke="#a3e635" strokeWidth="0.8" opacity="0.8" />
                  </g>
                  {/* Top Tier with glowing ARCHON Chevron Logo */}
                  <g data-motion="arch-tier" transform="translate(20, 20)">
                    <polygon points="100,0 200,45 100,90 0,45" fill="#162c20" stroke="#a3e635" strokeWidth="2.2" />
                    {/* Inner Chevron A */}
                    <path d="M100 28 L124 64 L114 64 L100 44 L86 64 L76 64 Z" fill="#a3e635" className="filter drop-shadow-[0_0_10px_#a3e635]" />
                  </g>
                </svg>
              </div>

              {/* 5 Satellite Orbital Zone Cards connected by dashed lines */}
              {/* 1. Frontend (Top-Left) */}
              <div data-motion="arch-zone" className="absolute top-[6%] left-[4%] z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0d1511]/95 border border-[#1f3025] shadow-[0_4px_20px_rgba(0,0,0,0.6)] backdrop-blur-md hover:border-[#a3e635]/60 transition-colors">
                <span className="w-6 h-6 rounded-lg bg-[#14221a] text-[#38bdf8] flex items-center justify-center text-xs">
                  <Monitor className="w-3.5 h-3.5" />
                </span>
                <div className="text-left">
                  <div className="text-xs font-semibold text-[#e6ebe3]">Frontend</div>
                  <div className="text-[10px] text-[#6b7c72] font-mono">(UI, Components)</div>
                </div>
              </div>

              {/* 2. Backend (Top-Right) */}
              <div data-motion="arch-zone" className="absolute top-[6%] right-[4%] z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0d1511]/95 border border-[#1f3025] shadow-[0_4px_20px_rgba(0,0,0,0.6)] backdrop-blur-md hover:border-[#a3e635]/60 transition-colors">
                <span className="w-6 h-6 rounded-lg bg-[#14221a] text-[#a3e635] flex items-center justify-center text-xs">
                  <Server className="w-3.5 h-3.5" />
                </span>
                <div className="text-left">
                  <div className="text-xs font-semibold text-[#e6ebe3]">Backend</div>
                  <div className="text-[10px] text-[#6b7c72] font-mono">(APIs, Services)</div>
                </div>
              </div>

              {/* 3. Database (Middle-Left) */}
              <div data-motion="arch-zone" className="absolute top-[52%] left-[0%] z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0d1511]/95 border border-[#1f3025] shadow-[0_4px_20px_rgba(0,0,0,0.6)] backdrop-blur-md hover:border-[#a3e635]/60 transition-colors">
                <span className="w-6 h-6 rounded-lg bg-[#14221a] text-[#34d399] flex items-center justify-center text-xs">
                  <Database className="w-3.5 h-3.5" />
                </span>
                <div className="text-left">
                  <div className="text-xs font-semibold text-[#e6ebe3]">Database</div>
                  <div className="text-[10px] text-[#6b7c72] font-mono">(Schemas, Models)</div>
                </div>
              </div>

              {/* 4. Integrations (Middle-Right) */}
              <div data-motion="arch-zone" className="absolute top-[52%] right-[0%] z-20 flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#0d1511]/95 border border-[#1f3025] shadow-[0_4px_20px_rgba(0,0,0,0.6)] backdrop-blur-md hover:border-[#a3e635]/60 transition-colors">
                <span className="w-6 h-6 rounded-lg bg-[#14221a] text-[#fbbf24] flex items-center justify-center text-xs">
                  <Cloud className="w-3.5 h-3.5" />
                </span>
                <div className="text-left">
                  <div className="text-xs font-semibold text-[#e6ebe3]">Integrations</div>
                  <div className="text-[10px] text-[#6b7c72] font-mono">(External Services)</div>
                </div>
              </div>

              {/* 5. Shared / Core (Bottom-Center) */}
              <div data-motion="arch-zone" className="absolute bottom-[2%] left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 px-4 py-2 rounded-xl bg-[#0d1511]/95 border border-[#1f3025] shadow-[0_4px_20px_rgba(0,0,0,0.6)] backdrop-blur-md hover:border-[#a3e635]/60 transition-colors">
                <span className="w-6 h-6 rounded-lg bg-[#14221a] text-[#a3e635] flex items-center justify-center text-xs">
                  <Sliders className="w-3.5 h-3.5" />
                </span>
                <div className="text-left">
                  <div className="text-xs font-semibold text-[#e6ebe3]">Shared / Core</div>
                  <div className="text-[10px] text-[#6b7c72] font-mono">(Utilities, Config)</div>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Architecture Intelligence Description & Bullet points */}
          <div data-motion="arch-copy" className="lg:col-span-5 space-y-6">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[11px] font-semibold tracking-[0.16em] uppercase text-[#a3e635]">
                ARCHITECTURE INTELLIGENCE
              </span>
              <span className="h-[1px] w-8 bg-[#a3e635]/50 inline-block" />
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-[44px] font-serif font-normal text-[#e6ebe3] tracking-tight leading-[1.14]">
              See the <span className="italic text-[#a3e635]">bigger picture</span> of your code.
            </h2>

            <p className="text-sm sm:text-base text-[#8d9991] leading-relaxed">
              A living, interactive architecture map that connects your systems, modules, and dependencies in a single view.
            </p>

            <div className="space-y-4 pt-2">
              {[
                'Auto-detects system boundaries',
                'Maps real dependency relationships',
                'Switch between 3D and 2D views',
                'Drill down from system to source code',
              ].map((item) => (
                <div key={item} data-motion="arch-check" className="flex items-center gap-3.5">
                  <span className="w-5 h-5 rounded-full bg-[#122418] border border-[#a3e635]/40 text-[#a3e635] flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                  </span>
                  <span className="text-sm font-medium text-[#c7d0c8]">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
         SECTION 6 — HOW ARCHON WORKS (Exact Reference Visual Replication)
         ========================================================================= */}
      <section id="workflow" className="py-24 sm:py-32 border-b border-[#1b2b22]/70 relative bg-[#070b09] overflow-hidden">
        {/* Ambient background curves & glow */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden">
          {/* Central radial glow behind Map step */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[750px] h-[380px] bg-[radial-gradient(ellipse_at_center,_rgba(163,230,53,0.18)_0%,_rgba(163,230,53,0.03)_50%,_transparent_75%)] blur-[70px]" />

          {/* Subtle sweeping ambient background wave lines */}
          <svg className="absolute inset-0 w-full h-full opacity-35" viewBox="0 0 1440 600" fill="none" preserveAspectRatio="none">
            <path
              d="M -100 220 C 350 80, 800 380, 1540 180"
              stroke="#a3e635"
              strokeOpacity="0.12"
              strokeWidth="1.2"
            />
            <path
              d="M -50 360 C 450 180, 950 480, 1500 290"
              stroke="#a3e635"
              strokeOpacity="0.08"
              strokeWidth="1"
            />
            <path
              d="M 150 50 C 480 280, 920 280, 1300 60"
              stroke="#a3e635"
              strokeOpacity="0.07"
              strokeWidth="1"
            />
          </svg>
        </div>

        <div className="max-w-[1400px] mx-auto px-4 sm:px-8 relative z-10">
          {/* Section Header */}
          <div data-motion="wf-header" className="text-center max-w-3xl mx-auto mb-20 sm:mb-24">
            {/* Eyebrow */}
            <div className="inline-flex items-center gap-3 mb-4">
              <span className="h-[1px] w-8 sm:w-12 bg-[#a3e635]/40 inline-block" />
              <span className="font-mono text-xs font-semibold tracking-[0.22em] uppercase">
                <span className="text-[#8d9991]">HOW </span>
                <span className="text-[#a3e635]">ARCHON</span>
                <span className="text-[#8d9991]"> WORKS</span>
              </span>
              <span className="h-[1px] w-8 sm:w-12 bg-[#a3e635]/40 inline-block" />
            </div>

            {/* Headline in Serif */}
            <h2 className="text-3xl sm:text-4xl md:text-5xl lg:text-[46px] font-serif font-normal text-[#e6ebe3] tracking-tight leading-[1.12] mb-4">
              From a GitHub URL to actionable<br className="hidden sm:inline" />
              {' '}insights in <span className="text-[#a3e635]">five simple steps.</span>
            </h2>

            {/* Supporting Description */}
            <p className="text-sm sm:text-base text-[#8d9991] max-w-xl mx-auto leading-relaxed font-sans">
              A focused pipeline that turns your codebase into architecture, understanding, and documentation.
            </p>
          </div>

          {/* Desktop 5-Step Connected Flow (lg:block) */}
          <div className="hidden lg:block relative min-h-[300px]">
            {/* Continuous Curved Connecting Line & Glowing Connection Points */}
            <div className="absolute inset-x-0 top-16 h-[140px] pointer-events-none z-0">
              <svg
                viewBox="0 0 1000 140"
                className="w-full h-full"
                fill="none"
                preserveAspectRatio="none"
              >
                <defs>
                  <filter id="wave-line-glow" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#a3e635" floodOpacity="0.8" />
                  </filter>
                  <filter id="node-point-glow" x="-50%" y="-50%" width="200%" height="200%">
                    <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="#a3e635" floodOpacity="1" />
                  </filter>
                </defs>

                {/* Continuous smooth bezier wave passing through all 5 steps */}
                <path
                  data-motion="wf-wave-line"
                  d="M 0 78 L 100 78 C 140 78, 160 88, 200 88 C 240 88, 260 78, 300 78 C 340 78, 360 48, 400 48 C 440 48, 460 38, 500 38 C 540 38, 560 48, 600 48 C 640 48, 660 78, 700 78 C 740 78, 760 88, 800 88 C 840 88, 860 78, 900 78 L 1000 78"
                  stroke="#a3e635"
                  strokeWidth="2"
                  filter="url(#wave-line-glow)"
                />

                {/* Glowing Connection Nodes midway between steps */}
                {/* Node 1: between Connect and Analyze */}
                <circle data-motion="wf-wave-dot" cx="200" cy="88" r="8" fill="#a3e635" fillOpacity="0.2" />
                <circle data-motion="wf-wave-dot" cx="200" cy="88" r="3.5" fill="#a3e635" filter="url(#node-point-glow)" className="archon-node-pulse" />

                {/* Node 2: between Analyze and Map */}
                <circle data-motion="wf-wave-dot" cx="400" cy="48" r="8" fill="#a3e635" fillOpacity="0.2" />
                <circle data-motion="wf-wave-dot" cx="400" cy="48" r="3.5" fill="#a3e635" filter="url(#node-point-glow)" className="archon-node-pulse" />

                {/* Node 3: between Map and Explain */}
                <circle data-motion="wf-wave-dot" cx="600" cy="48" r="8" fill="#a3e635" fillOpacity="0.2" />
                <circle data-motion="wf-wave-dot" cx="600" cy="48" r="3.5" fill="#a3e635" filter="url(#node-point-glow)" className="archon-node-pulse" />

                {/* Node 4: between Explain and Document */}
                <circle data-motion="wf-wave-dot" cx="800" cy="88" r="8" fill="#a3e635" fillOpacity="0.2" />
                <circle data-motion="wf-wave-dot" cx="800" cy="88" r="3.5" fill="#a3e635" filter="url(#node-point-glow)" className="archon-node-pulse" />
              </svg>
            </div>

            {/* 5 Step Columns */}
            <div className="grid grid-cols-5 gap-4 relative z-10">
              {[
                {
                  num: '01',
                  name: 'Connect',
                  desc: 'Add your GitHub repository.',
                  icon: Github,
                  isHero: false,
                },
                {
                  num: '02',
                  name: 'Analyze',
                  desc: 'Parse code, configs and structure.',
                  icon: Search,
                  isHero: false,
                },
                {
                  num: '03',
                  name: 'Map',
                  desc: 'Build architecture, modules and flows.',
                  icon: Layers,
                  isHero: true,
                },
                {
                  num: '04',
                  name: 'Explain',
                  desc: 'Generate code, API and dependency insights.',
                  icon: Sparkles,
                  isHero: false,
                },
                {
                  num: '05',
                  name: 'Document',
                  desc: 'Get a structured, searchable knowledge wiki.',
                  icon: BookOpen,
                  isHero: false,
                },
              ].map((item) => {
                const IconComponent = item.icon;
                return (
                  <div
                    key={item.num}
                    data-motion="wf-step-desktop"
                    className={`flex flex-col items-center text-center ${
                      item.isHero ? '-translate-y-6' : ''
                    }`}
                  >
                    {/* Number Badge Pill */}
                    <div className="mb-3.5">
                      {item.isHero ? (
                        <span className="inline-flex items-center justify-center px-3 py-0.5 rounded-md border border-[#a3e635] bg-[#142618] text-[#a3e635] text-xs font-mono font-bold shadow-[0_0_14px_rgba(163,230,53,0.45)]">
                          {item.num}
                        </span>
                      ) : (
                        <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md border border-[#273d2c] bg-[#0c1610] text-[#a3e635] text-[11px] font-mono font-medium">
                          {item.num}
                        </span>
                      )}
                    </div>

                    {/* Isometric Diamond Tile */}
                    <div className="relative flex items-center justify-center my-1 group transition-transform duration-300 hover:scale-105 cursor-default">
                      {item.isHero ? (
                        /* Hero Step 03 Map: Larger, glowing, illuminated tile */
                        <div className="relative w-32 h-24 flex items-center justify-center">
                          {/* Radial platform back-glow */}
                          <div className="absolute inset-0 bg-[#a3e635]/30 rounded-full blur-[24px] pointer-events-none archon-map-aura" />

                          <svg
                            viewBox="0 0 140 100"
                            className="w-full h-full drop-shadow-[0_12px_32px_rgba(0,0,0,0.85)] filter"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <defs>
                              <linearGradient id="hero-tile-bevel" x1="0%" y1="0%" x2="100%" y2="100%">
                                <stop offset="0%" stopColor="#1a3821" />
                                <stop offset="50%" stopColor="#224d2d" />
                                <stop offset="100%" stopColor="#122417" />
                              </linearGradient>
                              <linearGradient id="hero-tile-surface" x1="0%" y1="0%" x2="0%" y2="100%">
                                <stop offset="0%" stopColor="#255030" />
                                <stop offset="100%" stopColor="#0e2013" />
                              </linearGradient>
                            </defs>

                            {/* 3D Extrusion Bevel */}
                            <path
                              d="M 14 42 L 14 54 Q 14 58 18 61 L 66 88 Q 70 90 74 88 L 122 61 Q 126 58 126 54 L 126 42 L 74 72 Q 70 74 66 72 Z"
                              fill="url(#hero-tile-bevel)"
                              stroke="#2b5e38"
                              strokeWidth="1.2"
                            />
                            {/* Glowing bottom bevel highlight */}
                            <path
                              d="M 16 56 L 68 85 Q 70 86 72 85 L 124 56"
                              stroke="#a3e635"
                              strokeWidth="2"
                              strokeOpacity="0.85"
                              strokeLinecap="round"
                              fill="none"
                            />

                            {/* Top Isometric Diamond Surface */}
                            <path
                              d="M 68 12 Q 70 10 72 12 L 124 41 Q 127 43 124 45 L 72 73 Q 70 74 68 73 L 16 45 Q 13 43 16 41 Z"
                              fill="url(#hero-tile-surface)"
                              stroke="#a3e635"
                              strokeWidth="2"
                            />
                          </svg>

                          {/* Upright Icon Centered */}
                          <div className="absolute inset-0 flex items-center justify-center -translate-y-2 text-[#a3e635]">
                            <IconComponent className="w-8 h-8 stroke-[2.2] drop-shadow-[0_0_12px_rgba(163,230,53,0.85)]" />
                          </div>
                        </div>
                      ) : (
                        /* Standard Step (01, 02, 04, 05) Isometric Tile */
                        <div className="relative w-28 h-20 flex items-center justify-center">
                          <svg
                            viewBox="0 0 120 84"
                            className="w-full h-full drop-shadow-[0_8px_20px_rgba(0,0,0,0.7)]"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            <defs>
                              <linearGradient id={`std-bevel-${item.num}`} x1="0%" y1="0%" x2="100%" y2="100%">
                                <stop offset="0%" stopColor="#122417" />
                                <stop offset="50%" stopColor="#183321" />
                                <stop offset="100%" stopColor="#0c1710" />
                              </linearGradient>
                              <linearGradient id={`std-surface-${item.num}`} x1="0%" y1="0%" x2="0%" y2="100%">
                                <stop offset="0%" stopColor="#162c1d" />
                                <stop offset="100%" stopColor="#0a130c" />
                              </linearGradient>
                            </defs>

                            {/* 3D Extrusion Bevel */}
                            <path
                              d="M 12 36 L 12 46 Q 12 50 16 52 L 56 74 Q 60 76 64 74 L 104 52 Q 108 50 108 46 L 108 36 L 64 61 Q 60 63 56 61 Z"
                              fill={`url(#std-bevel-${item.num})`}
                              stroke="#1e3825"
                              strokeWidth="1"
                            />
                            {/* Glowing bottom edge highlight */}
                            <path
                              d="M 14 48 L 58 72 Q 60 73 62 72 L 106 48"
                              stroke="#a3e635"
                              strokeWidth="1.4"
                              strokeOpacity="0.5"
                              strokeLinecap="round"
                              fill="none"
                            />

                            {/* Top Isometric Diamond Surface */}
                            <path
                              d="M 58 8 Q 60 7 62 8 L 106 33 Q 108 34 106 36 L 62 61 Q 60 62 58 61 L 14 36 Q 12 34 14 33 Z"
                              fill={`url(#std-surface-${item.num})`}
                              stroke="#a3e635"
                              strokeWidth="1.4"
                              strokeOpacity="0.75"
                            />
                          </svg>

                          {/* Upright Icon Centered */}
                          <div className="absolute inset-0 flex items-center justify-center -translate-y-2 text-[#a3e635]">
                            <IconComponent className="w-6 h-6 stroke-[2]" />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Step Title in Serif */}
                    <h3
                      className={`font-serif text-[#e6ebe3] tracking-tight mt-5 mb-1.5 ${
                        item.isHero ? 'text-xl font-medium' : 'text-lg font-normal'
                      }`}
                    >
                      {item.name}
                    </h3>

                    {/* Step Description */}
                    <p className="text-xs sm:text-[13px] text-[#8d9991] font-sans leading-relaxed max-w-[170px] mx-auto">
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile & Tablet Responsive Flow (< lg) */}
          <div className="lg:hidden relative">
            {/* Vertical glowing spine connecting all steps */}
            <div className="absolute left-[34px] sm:left-1/2 sm:-translate-x-1/2 top-10 bottom-10 w-[2px] bg-gradient-to-b from-[#a3e635]/80 via-[#a3e635] to-[#a3e635]/80 shadow-[0_0_8px_rgba(163,230,53,0.8)] z-0" />

            <div className="flex flex-col gap-10 relative z-10">
              {[
                {
                  num: '01',
                  name: 'Connect',
                  desc: 'Add your GitHub repository.',
                  icon: Github,
                  isHero: false,
                },
                {
                  num: '02',
                  name: 'Analyze',
                  desc: 'Parse code, configs and structure.',
                  icon: Search,
                  isHero: false,
                },
                {
                  num: '03',
                  name: 'Map',
                  desc: 'Build architecture, modules and flows.',
                  icon: Layers,
                  isHero: true,
                },
                {
                  num: '04',
                  name: 'Explain',
                  desc: 'Generate code, API and dependency insights.',
                  icon: Sparkles,
                  isHero: false,
                },
                {
                  num: '05',
                  name: 'Document',
                  desc: 'Get a structured, searchable knowledge wiki.',
                  icon: BookOpen,
                  isHero: false,
                },
              ].map((item) => {
                const IconComponent = item.icon;
                return (
                  <div
                    key={item.num}
                    data-motion="wf-step-mobile"
                    className={`flex items-center gap-6 sm:gap-8 ${
                      item.isHero ? 'sm:scale-105' : ''
                    }`}
                  >
                    {/* Isometric Tile Container & Badge */}
                    <div className="relative shrink-0 flex flex-col items-center">
                      <div className="mb-2">
                        {item.isHero ? (
                          <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md border border-[#a3e635] bg-[#142618] text-[#a3e635] text-[11px] font-mono font-bold shadow-[0_0_10px_rgba(163,230,53,0.4)]">
                            {item.num}
                          </span>
                        ) : (
                          <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md border border-[#273d2c] bg-[#0c1610] text-[#a3e635] text-[10px] font-mono">
                            {item.num}
                          </span>
                        )}
                      </div>

                      <div className="relative w-18 h-14 flex items-center justify-center">
                        {item.isHero && (
                          <div className="absolute inset-0 bg-[#a3e635]/25 rounded-full blur-[14px] pointer-events-none" />
                        )}
                        <svg
                          viewBox="0 0 120 84"
                          className="w-16 h-12 drop-shadow-[0_6px_16px_rgba(0,0,0,0.7)]"
                          fill="none"
                        >
                          <path
                            d="M 12 36 L 12 46 Q 12 50 16 52 L 56 74 Q 60 76 64 74 L 104 52 Q 108 50 108 46 L 108 36 L 64 61 Q 60 63 56 61 Z"
                            fill="#162e1d"
                            stroke="#23422a"
                            strokeWidth="1"
                          />
                          <path
                            d="M 14 48 L 58 72 Q 60 73 62 72 L 106 48"
                            stroke="#a3e635"
                            strokeWidth="1.4"
                            strokeOpacity="0.6"
                            fill="none"
                          />
                          <path
                            d="M 58 8 Q 60 7 62 8 L 106 33 Q 108 34 106 36 L 62 61 Q 60 62 58 61 L 14 36 Q 12 34 14 33 Z"
                            fill="#0d1811"
                            stroke="#a3e635"
                            strokeWidth={item.isHero ? 2 : 1.4}
                          />
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center -translate-y-1 text-[#a3e635]">
                          <IconComponent className="w-5 h-5 stroke-[2]" />
                        </div>
                      </div>
                    </div>

                    {/* Step Content */}
                    <div className="text-left">
                      <h3
                        className={`font-serif text-[#e6ebe3] tracking-tight mb-1 ${
                          item.isHero ? 'text-xl font-medium' : 'text-lg font-normal'
                        }`}
                      >
                        {item.name}
                      </h3>
                      <p className="text-xs sm:text-sm text-[#8d9991] font-sans leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
         SECTION 7 — FINAL CTA & TECHNICAL FOOTER
         ========================================================================= */}
      <footer data-motion="footer" className={`${palette.surface} pt-16 pb-12 border-t border-[#1b2b22]`}>
        <div className="max-w-[1400px] mx-auto px-4 sm:px-8">
          <div
            data-motion="footer-cta"
            className={`border border-[#1b2b22] bg-[#080c0a] p-8 sm:p-12 mb-14 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8 relative rounded-2xl overflow-hidden archon-interactive-panel`}
          >
            <div className="max-w-2xl">
              <div className="font-mono text-xs uppercase text-[#a3e635] mb-2">
                // READY FOR CODEBASE DECONSTRUCTION
              </div>
              <h2 className="text-2xl sm:text-4xl font-serif font-normal tracking-tight text-[#e6ebe3] mb-3">
                Turn any GitHub repository into structured engineering intelligence.
              </h2>
              <p className="text-sm sm:text-base text-[#8d9991]">
                Submit a repository URL to generate architecture diagrams and all six technical documentation artifacts in seconds.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                onClick={() => {
                  setCurrentView('dashboard');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="archon-button-glow px-6 py-3.5 bg-[#a3e635] text-[#080c0a] font-mono text-xs font-bold uppercase tracking-wider rounded-xl flex items-center gap-2 shadow-[0_0_20px_rgba(163,230,53,0.25)] hover:bg-[#bbf451] transition-all"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Launch Developer Dashboard</span>
              </button>

              <button
                onClick={() => scrollToSection('capabilities')}
                className="px-5 py-3.5 border border-[#1b2b22] bg-[#0c120f] hover:border-[#a3e635]/40 text-[#c7d0c8] font-mono text-xs uppercase tracking-wider rounded-xl transition-colors"
              >
                Inspect Capabilities
              </button>
            </div>
          </div>

          <div
            data-motion="footer-bar"
            className={`pt-8 border-t border-[#1b2b22] flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs text-[#68756e]`}
          >
            <div className="flex items-center gap-3">
              <span className="font-bold text-[#e6ebe3] tracking-widest">ARCHON</span>
              <span>—</span>
              <span>INTELLIGENT CODEBASE ANALYSIS PLATFORM</span>
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <button
                onClick={() => {
                  setCurrentView('dashboard');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex items-center gap-1.5 hover:text-[#a3e635] transition-colors"
              >
                <span>Open Dashboard</span>
                <kbd className="px-1.5 py-0.5 text-[10px] border border-[#1b2b22] bg-[#0c120f]">⌘K</kbd>
              </button>
              <button
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                className="hover:text-[#a3e635] transition-colors"
              >
                Theme: {isDark ? 'Dark (#0B0F10)' : 'Light (#F5F6F1)'}
              </button>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#a3e635] shadow-[0_0_8px_#a3e635]" />
                <span className="text-[#a3e635]">ALL SYSTEMS NOMINAL</span>
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}