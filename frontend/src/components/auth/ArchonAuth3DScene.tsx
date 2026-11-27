import { memo, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import gsap from 'gsap'

interface ArchonAuth3DSceneProps {
  reducedMotion: boolean
  compact?: boolean
}

interface LabelCoord {
  x: number
  y: number
  visible: boolean
}

interface ProjectedLabels {
  analyze: LabelCoord
  map: LabelCoord
  document: LabelCoord
}

function createRoundedRectShape(size: number, radius: number): THREE.Shape {
  const half = size / 2
  const r = Math.min(radius, half * 0.45)
  const shape = new THREE.Shape()
  shape.moveTo(-half + r, -half)
  shape.lineTo(half - r, -half)
  shape.quadraticCurveTo(half, -half, half, -half + r)
  shape.lineTo(half, half - r)
  shape.quadraticCurveTo(half, half, half - r, half)
  shape.lineTo(-half + r, half)
  shape.quadraticCurveTo(-half, half, -half, half - r)
  shape.lineTo(-half, -half + r)
  shape.quadraticCurveTo(-half, -half, -half + r, -half)
  return shape
}

function createRadialGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 126)
  grad.addColorStop(0, innerHex)
  grad.addColorStop(0.32, midHex)
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

function createPlatformGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')!

  ctx.clearRect(0, 0, 512, 512)

  // Subtle dark green glass tint gradient
  const bgGrad = ctx.createLinearGradient(0, 0, 512, 512)
  bgGrad.addColorStop(0, 'rgba(22, 34, 24, 0.25)')
  bgGrad.addColorStop(0.5, 'rgba(10, 16, 12, 0.08)')
  bgGrad.addColorStop(1, 'rgba(163, 230, 53, 0.14)')
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, 512, 512)

  // Fine architectural grid lines
  const step = 32
  ctx.strokeStyle = 'rgba(163, 230, 53, 0.11)'
  ctx.lineWidth = 1
  for (let i = step; i < 512; i += step) {
    ctx.beginPath()
    ctx.moveTo(i + 0.5, 16)
    ctx.lineTo(i + 0.5, 496)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(16, i + 0.5)
    ctx.lineTo(496, i + 0.5)
    ctx.stroke()
  }

  // Micro dots at select intersections
  ctx.fillStyle = 'rgba(217, 249, 157, 0.28)'
  for (let x = step * 2; x < 512; x += step * 2) {
    for (let y = step * 2; y < 512; y += step * 2) {
      ctx.beginPath()
      ctx.arc(x, y, 1.3, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // Mask outer margin softly
  const mask = ctx.createRadialGradient(256, 256, 120, 256, 256, 280)
  mask.addColorStop(0, 'rgba(0,0,0,0)')
  mask.addColorStop(1, 'rgba(0,0,0,0.85)')
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, 512, 512)
  ctx.globalCompositeOperation = 'source-over'

  const tex = new THREE.CanvasTexture(canvas)
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function createParticleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30)
  grad.addColorStop(0, 'rgba(236, 253, 189, 1)')
  grad.addColorStop(0.35, 'rgba(163, 230, 53, 0.7)')
  grad.addColorStop(1, 'rgba(163, 230, 53, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(canvas)
  tex.needsUpdate = true
  return tex
}

function createArchonEmblemGeometry(): THREE.ExtrudeGeometry {
  // Stylized geometric chevron "A" emblem matching ARCHON identity
  const shape = new THREE.Shape()
  // Left & apex outer contour -> right leg -> inner notch -> crossbar apex -> back to left leg
  shape.moveTo(-0.46, -0.44)
  shape.lineTo(-0.06, 0.50)
  shape.lineTo(0.06, 0.50)
  shape.lineTo(0.46, -0.44)
  shape.lineTo(0.24, -0.44)
  shape.lineTo(0.11, -0.13)
  shape.lineTo(-0.07, -0.13)
  shape.lineTo(-0.18, -0.44)
  shape.closePath()

  // Inner triangular cutout
  const hole = new THREE.Path()
  hole.moveTo(-0.04, 0.03)
  hole.lineTo(0.0, 0.25)
  hole.lineTo(0.06, 0.03)
  hole.closePath()
  shape.holes.push(hole)

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 3,
  })
  geo.center()
  geo.rotateX(-Math.PI / 2)
  geo.rotateY(0.32)
  return geo
}

function ArchonFallbackSVG() {
  return (
    <div className="auth-3d-fallback" aria-hidden="true">
      <svg viewBox="0 0 420 420" className="w-full h-full max-w-[380px] opacity-90">
        <defs>
          <linearGradient id="fbEdge" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d9f99d" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#a3e635" stopOpacity="0.25" />
          </linearGradient>
        </defs>
        <g transform="translate(210, 290)">
          <polygon points="0,-58 128,0 0,58 -128,0" fill="#0c1510" fillOpacity="0.8" stroke="url(#fbEdge)" strokeWidth="1.5" />
        </g>
        <g transform="translate(210, 225)">
          <polygon points="0,-58 128,0 0,58 -128,0" fill="#0f1b14" fillOpacity="0.82" stroke="url(#fbEdge)" strokeWidth="1.5" />
        </g>
        <g transform="translate(210, 160)">
          <polygon points="0,-58 128,0 0,58 -128,0" fill="#132219" fillOpacity="0.88" stroke="#c4f06b" strokeWidth="1.8" />
          <path d="M0,-24 L26,20 L13,20 L0,-2 L-13,20 L-26,20 Z" fill="#d9f99d" />
        </g>
      </svg>
    </div>
  )
}

export const ArchonAuth3DScene = memo(function ArchonAuth3DScene({
  reducedMotion,
  compact = false,
}: ArchonAuth3DSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const envOverlayRef = useRef<HTMLDivElement | null>(null)
  const labelAnalyzeRef = useRef<HTMLDivElement | null>(null)
  const labelMapRef = useRef<HTMLDivElement | null>(null)
  const labelDocumentRef = useRef<HTMLDivElement | null>(null)

  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false
    try {
      const probe = document.createElement('canvas')
      return !(probe.getContext('webgl2') || probe.getContext('webgl') || probe.getContext('experimental-webgl'))
    } catch {
      return true
    }
  })
  const [labels, setLabels] = useState<ProjectedLabels>({
    analyze: { x: 0, y: 0, visible: false },
    map: { x: 0, y: 0, visible: false },
    document: { x: 0, y: 0, visible: false },
  })

  useEffect(() => {
    if (webglUnavailable) return
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer | null = null
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      })
    } catch {
      queueMicrotask(() => setWebglUnavailable(true))
      return
    }

    const width = container.clientWidth || 640
    const height = container.clientHeight || 640

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.15
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()

    const camera = new THREE.PerspectiveCamera(compact ? 34 : 30, width / height, 0.1, 100)
    camera.position.set(5.4, 3.85, 6.2)
    camera.lookAt(compact ? 0 : 0.25, -0.02, 0)

    // Lighting setup: restrained architectural lighting with lime under-lighting & rim specular
    const ambientLight = new THREE.AmbientLight(0x1f3326, 1.3)
    scene.add(ambientLight)

    const keyLight = new THREE.DirectionalLight(0xe6f9c8, 1.8)
    keyLight.position.set(4.5, 8.5, 4.0)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0xa3e635, 1.5)
    rimLight.position.set(-5.0, 2.5, 5.5)
    scene.add(rimLight)

    const floorPointLight = new THREE.PointLight(0xa3e635, 0, 8, 1.6)
    floorPointLight.position.set(-0.6, -1.65, 1.15)
    scene.add(floorPointLight)

    const emblemPointLight = new THREE.PointLight(0xd9f99d, 0, 5.5, 1.8)
    emblemPointLight.position.set(0, 1.35, 0)
    scene.add(emblemPointLight)

    // Master structure group rotated so corners align with reference isometric silhouette
    const structureRoot = new THREE.Group()
    structureRoot.rotation.y = -0.36
    structureRoot.position.set(compact ? 0 : -0.15, compact ? 0.05 : -0.02, 0)
    if (compact) {
      structureRoot.scale.setScalar(0.84)
    }
    scene.add(structureRoot)

    // Shared procedural textures
    const gridTexture = createPlatformGridTexture()
    const cornerGlowTexture = createRadialGlowTexture(
      'rgba(236, 253, 189, 0.95)',
      'rgba(163, 230, 53, 0.4)',
    )
    const floorGlowTexture = createRadialGlowTexture(
      'rgba(163, 230, 53, 0.42)',
      'rgba(74, 124, 44, 0.12)',
    )
    const particleTexture = createParticleTexture()

    // Shared platform geometry
    const slabSize = 2.95
    const slabShape = createRoundedRectShape(slabSize, 0.16)
    const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 3,
    })
    slabGeo.center()
    slabGeo.rotateX(-Math.PI / 2)

    const gridPlaneGeo = new THREE.PlaneGeometry(slabSize * 0.94, slabSize * 0.94)
    gridPlaneGeo.rotateX(-Math.PI / 2)

    // Uniformly spaced points along the rounded square expanded slightly to match bevel rim
    const outlinePoints2D = slabShape.getSpacedPoints(180)
    const rimScale = (slabSize + 0.026) / slabSize
    const curvePoints3D = outlinePoints2D
      .slice(0, -1)
      .map((p) => new THREE.Vector3(p.x * rimScale, 0, p.y * rimScale))
    const closedCurve = new THREE.CatmullRomCurve3(curvePoints3D, true, 'centripetal', 0.2)
    const edgeTubeGeo = new THREE.TubeGeometry(closedCurve, 192, 0.009, 6, true)
    const edgeHaloGeo = new THREE.TubeGeometry(closedCurve, 192, 0.026, 6, true)

    const disposableGeometries: THREE.BufferGeometry[] = [
      slabGeo,
      gridPlaneGeo,
      edgeTubeGeo,
      edgeHaloGeo,
    ]
    const disposableMaterials: THREE.Material[] = []
    const disposableTextures: THREE.Texture[] = [
      gridTexture,
      cornerGlowTexture,
      floorGlowTexture,
      particleTexture,
    ]

    interface LayerRig {
      group: THREE.Group
      glassMat: THREE.MeshPhysicalMaterial
      gridMat: THREE.MeshBasicMaterial
      edgeMat: THREE.MeshBasicMaterial
      haloMat: THREE.MeshBasicMaterial
      cornerSpriteMat: THREE.SpriteMaterial
      nodeMat: THREE.MeshBasicMaterial
      anchorObj: THREE.Object3D
      targetY: number
      targetGlassOpacity: number
      targetEdgeOpacity: number
      targetHaloOpacity: number
    }

    function createPlatformLayer(
      targetY: number,
      tintHex: number,
      targetGlassOpacity: number,
      targetEdgeOpacity: number,
      targetHaloOpacity: number,
      hasCornerGlow: boolean,
    ): LayerRig {
      const group = new THREE.Group()
      structureRoot.add(group)

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: tintHex,
        metalness: 0.14,
        roughness: 0.28,
        clearcoat: 0.45,
        clearcoatRoughness: 0.32,
        reflectivity: 0.7,
        transparent: true,
        opacity: 0,
        emissive: new THREE.Color(0x0d1b12),
        emissiveIntensity: 0.25,
      })
      const slabMesh = new THREE.Mesh(slabGeo, glassMat)
      group.add(slabMesh)

      const gridMat = new THREE.MeshBasicMaterial({
        map: gridTexture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
      const gridMesh = new THREE.Mesh(gridPlaneGeo, gridMat)
      gridMesh.position.y = 0.038
      group.add(gridMesh)

      const edgeMat = new THREE.MeshBasicMaterial({
        color: 0xc4f06b,
        transparent: true,
        opacity: 0,
      })
      const edgeMesh = new THREE.Mesh(edgeTubeGeo, edgeMat)
      edgeMesh.position.y = 0.012
      group.add(edgeMesh)

      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xa3e635,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const haloMesh = new THREE.Mesh(edgeHaloGeo, haloMat)
      haloMesh.position.y = 0.012
      group.add(haloMesh)

      const cornerSpriteMat = new THREE.SpriteMaterial({
        map: cornerGlowTexture,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      if (hasCornerGlow) {
        const cornerSprite = new THREE.Sprite(cornerSpriteMat)
        cornerSprite.position.set(slabSize * 0.48, 0.015, slabSize * 0.48)
        cornerSprite.scale.set(0.85, 0.85, 1)
        group.add(cornerSprite)
      }

      // Small corner connection node dot
      const nodeGeo = new THREE.SphereGeometry(0.032, 12, 12)
      disposableGeometries.push(nodeGeo)
      const nodeMat = new THREE.MeshBasicMaterial({
        color: 0xd9f99d,
        transparent: true,
        opacity: 0,
      })
      const nodeMesh = new THREE.Mesh(nodeGeo, nodeMat)
      nodeMesh.position.set(slabSize * 0.46, 0.015, -slabSize * 0.2)
      group.add(nodeMesh)

      // Anchor point for HTML leader label
      const anchorObj = new THREE.Object3D()
      anchorObj.position.set(slabSize * 0.49, 0.02, -slabSize * 0.34)
      group.add(anchorObj)

      disposableMaterials.push(glassMat, gridMat, edgeMat, haloMat, cornerSpriteMat, nodeMat)

      return {
        group,
        glassMat,
        gridMat,
        edgeMat,
        haloMat,
        cornerSpriteMat,
        nodeMat,
        anchorObj,
        targetY,
        targetGlassOpacity,
        targetEdgeOpacity,
        targetHaloOpacity,
      }
    }

    const bottomLayer = createPlatformLayer(-0.82, 0x070d09, 0.76, 0.62, 0.16, true)
    const middleLayer = createPlatformLayer(0.0, 0x0a130e, 0.82, 0.78, 0.22, true)
    const topLayer = createPlatformLayer(0.82, 0x0e1a13, 0.88, 0.95, 0.32, true)

    // Floor ambient glow pool directly under bottom platform
    const floorGlowMat = new THREE.SpriteMaterial({
      map: floorGlowTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    disposableMaterials.push(floorGlowMat)
    const floorGlowSprite = new THREE.Sprite(floorGlowMat)
    floorGlowSprite.position.set(-0.3, -1.28, 0.45)
    floorGlowSprite.scale.set(5.2, 2.8, 1)
    structureRoot.add(floorGlowSprite)

    // Subtle vertical alignment filament connecting the three layers at the right corner
    const connectorPoints = [
      new THREE.Vector3(slabSize * 0.46, -0.82, -slabSize * 0.2),
      new THREE.Vector3(slabSize * 0.46, 0.0, -slabSize * 0.2),
      new THREE.Vector3(slabSize * 0.46, 0.82, -slabSize * 0.2),
    ]
    const connectorGeo = new THREE.BufferGeometry().setFromPoints(connectorPoints)
    const connectorMat = new THREE.LineBasicMaterial({
      color: 0xa3e635,
      transparent: true,
      opacity: 0,
    })
    disposableGeometries.push(connectorGeo)
    disposableMaterials.push(connectorMat)
    const connectorLine = new THREE.Line(connectorGeo, connectorMat)
    structureRoot.add(connectorLine)

    // ARCHON 3D Emblem resting above the top platform
    const emblemGroup = new THREE.Group()
    structureRoot.add(emblemGroup)

    const emblemGeo = createArchonEmblemGeometry()
    disposableGeometries.push(emblemGeo)
    const emblemMat = new THREE.MeshStandardMaterial({
      color: 0xd9f99d,
      emissive: new THREE.Color(0xa3e635),
      emissiveIntensity: 0,
      metalness: 0.25,
      roughness: 0.2,
      transparent: true,
      opacity: 0,
    })
    disposableMaterials.push(emblemMat)
    const emblemMesh = new THREE.Mesh(emblemGeo, emblemMat)
    emblemGroup.add(emblemMesh)

    const emblemAuraMat = new THREE.SpriteMaterial({
      map: cornerGlowTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    disposableMaterials.push(emblemAuraMat)
    const emblemAura = new THREE.Sprite(emblemAuraMat)
    emblemAura.position.set(0, -0.02, 0)
    emblemAura.scale.set(2.3, 2.3, 1)
    emblemGroup.add(emblemAura)

    // Delicate orbital curves surrounding the structure
    const orbitalGroup = new THREE.Group()
    scene.add(orbitalGroup)

    const orbitMaterials: THREE.LineBasicMaterial[] = []
    function createOrbitArc(radiusX: number, radiusZ: number, tiltX: number, tiltZ: number, yOffset: number) {
      const curve = new THREE.EllipseCurve(0, 0, radiusX, radiusZ, 0, Math.PI * 2, false, 0)
      const pts = curve.getPoints(120).map((p) => new THREE.Vector3(p.x, 0, p.y))
      const geo = new THREE.BufferGeometry().setFromPoints(pts)
      const mat = new THREE.LineBasicMaterial({
        color: 0xa3e635,
        transparent: true,
        opacity: 0,
      })
      disposableGeometries.push(geo)
      disposableMaterials.push(mat)
      orbitMaterials.push(mat)
      const loop = new THREE.LineLoop(geo, mat)
      loop.rotation.set(tiltX, 0, tiltZ)
      loop.position.y = yOffset
      orbitalGroup.add(loop)
      return loop
    }

    const orbit1 = createOrbitArc(3.45, 2.55, 0.34, 0.22, -0.05)
    const orbit2 = createOrbitArc(4.15, 3.1, -0.24, -0.18, -0.25)

    // Small glowing orbital nodes riding the curves
    const orbDotGeo = new THREE.SphereGeometry(0.036, 12, 12)
    disposableGeometries.push(orbDotGeo)
    const orbDotMat = new THREE.MeshBasicMaterial({
      color: 0xe6f9c8,
      transparent: true,
      opacity: 0,
    })
    disposableMaterials.push(orbDotMat)
    const orbDot1 = new THREE.Mesh(orbDotGeo, orbDotMat)
    orbDot1.position.set(-2.2, 0.85, 2.15)
    orbit1.add(orbDot1)

    const orbDot2 = new THREE.Mesh(orbDotGeo, orbDotMat)
    orbDot2.position.set(2.6, -0.6, -1.9)
    orbit2.add(orbDot2)

    // Subtle floating particle cloud
    const particleCount = 48
    const pPositions = new Float32Array(particleCount * 3)
    const pSpeeds = new Float32Array(particleCount)
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.4
      const dist = 1.2 + Math.random() * 2.4
      pPositions[i * 3] = Math.cos(angle) * dist
      pPositions[i * 3 + 1] = (Math.random() - 0.45) * 2.5
      pPositions[i * 3 + 2] = Math.sin(angle) * dist
      pSpeeds[i] = 0.25 + Math.random() * 0.45
    }
    const particleGeo = new THREE.BufferGeometry()
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3))
    const particleMat = new THREE.PointsMaterial({
      size: 0.095,
      map: particleTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    disposableGeometries.push(particleGeo)
    disposableMaterials.push(particleMat)
    const particles = new THREE.Points(particleGeo, particleMat)
    structureRoot.add(particles)

    // Projection helper for the 3 minimal callout labels
    const tempVec = new THREE.Vector3()
    const updateLabelPositions = () => {
      const w = container.clientWidth || width
      const h = container.clientHeight || height

      const project = (obj: THREE.Object3D): LabelCoord => {
        obj.getWorldPosition(tempVec)
        tempVec.project(camera)
        const x = (tempVec.x * 0.5 + 0.5) * w
        const y = (-tempVec.y * 0.5 + 0.5) * h
        return {
          x,
          y,
          visible: tempVec.z < 1,
        }
      }

      setLabels({
        analyze: project(topLayer.anchorObj),
        map: project(middleLayer.anchorObj),
        document: project(bottomLayer.anchorObj),
      })
    }

    // Track assembly completion for gentle idle animation
    let assemblyComplete = false
    const emblemTargetY = topLayer.targetY + 0.058

    const applyFinalAssembledState = () => {
      if (envOverlayRef.current) envOverlayRef.current.style.opacity = '1'
      orbitMaterials.forEach((m, idx) => {
        m.opacity = idx === 0 ? 0.28 : 0.16
      })
      orbDotMat.opacity = 0.9
      particleMat.opacity = 0.72
      floorGlowMat.opacity = 0.95
      floorPointLight.intensity = 2.6
      connectorMat.opacity = 0.26

      ;[bottomLayer, middleLayer, topLayer].forEach((layer) => {
        layer.group.position.y = layer.targetY
        layer.glassMat.opacity = layer.targetGlassOpacity
        layer.gridMat.opacity = 0.78
        layer.edgeMat.opacity = layer.targetEdgeOpacity
        layer.haloMat.opacity = layer.targetHaloOpacity
        layer.cornerSpriteMat.opacity = 0.85
        layer.nodeMat.opacity = 0.9
      })

      emblemGroup.position.y = emblemTargetY
      emblemGroup.scale.setScalar(1)
      emblemMat.opacity = 1
      emblemMat.emissiveIntensity = 1.05
      emblemAuraMat.opacity = 0.65
      emblemPointLight.intensity = 1.8

      ;[labelAnalyzeRef.current, labelMapRef.current, labelDocumentRef.current].forEach((el) => {
        if (el) el.style.opacity = '1'
      })

      assemblyComplete = true
      updateLabelPositions()
    }

    let masterTl: gsap.core.Timeline | null = null

    if (reducedMotion) {
      applyFinalAssembledState()
    } else {
      // Initial pre-assembly positions
      bottomLayer.group.position.y = -2.35
      middleLayer.group.position.y = -1.45
      topLayer.group.position.y = 2.35
      emblemGroup.position.y = 2.85
      emblemGroup.scale.setScalar(0.72)

      masterTl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        onComplete: () => {
          assemblyComplete = true
        },
      })

      // Stage 1 — Environment initialization
      if (envOverlayRef.current) {
        masterTl.fromTo(
          envOverlayRef.current,
          { opacity: 0 },
          { opacity: 1, duration: 0.7, ease: 'power2.out' },
          0,
        )
      }
      masterTl.to(orbitMaterials[0], { opacity: 0.28, duration: 0.8, ease: 'power2.out' }, 0.05)
      masterTl.to(orbitMaterials[1], { opacity: 0.16, duration: 0.8, ease: 'power2.out' }, 0.12)
      masterTl.to(orbDotMat, { opacity: 0.85, duration: 0.6, ease: 'power2.out' }, 0.2)
      masterTl.to(particleMat, { opacity: 0.7, duration: 0.9, ease: 'power2.out' }, 0.1)

      // Stage 2 — Bottom platform rises from below
      masterTl.to(
        bottomLayer.group.position,
        { y: bottomLayer.targetY, duration: 1.0, ease: 'power3.out' },
        0.22,
      )
      masterTl.to(
        bottomLayer.glassMat,
        { opacity: bottomLayer.targetGlassOpacity, duration: 0.8, ease: 'power2.out' },
        0.25,
      )
      masterTl.to(bottomLayer.gridMat, { opacity: 0.72, duration: 0.75 }, 0.35)
      masterTl.to(
        bottomLayer.edgeMat,
        { opacity: bottomLayer.targetEdgeOpacity, duration: 0.7, ease: 'power2.inOut' },
        0.48,
      )
      masterTl.to(bottomLayer.haloMat, { opacity: bottomLayer.targetHaloOpacity, duration: 0.7 }, 0.5)
      masterTl.to(bottomLayer.cornerSpriteMat, { opacity: 0.85, duration: 0.65 }, 0.58)
      masterTl.to(floorGlowMat, { opacity: 0.95, duration: 0.85, ease: 'power2.out' }, 0.45)
      masterTl.to(floorPointLight, { intensity: 2.5, duration: 0.85 }, 0.45)

      // Stage 3 — Middle platform rises independently and aligns above bottom
      masterTl.to(
        middleLayer.group.position,
        { y: middleLayer.targetY, duration: 0.95, ease: 'power3.out' },
        0.72,
      )
      masterTl.to(
        middleLayer.glassMat,
        { opacity: middleLayer.targetGlassOpacity, duration: 0.75, ease: 'power2.out' },
        0.76,
      )
      masterTl.to(middleLayer.gridMat, { opacity: 0.75, duration: 0.7 }, 0.86)
      masterTl.to(
        middleLayer.edgeMat,
        { opacity: middleLayer.targetEdgeOpacity, duration: 0.65, ease: 'power2.inOut' },
        0.96,
      )
      masterTl.to(middleLayer.haloMat, { opacity: middleLayer.targetHaloOpacity, duration: 0.65 }, 0.98)
      masterTl.to(middleLayer.cornerSpriteMat, { opacity: 0.8, duration: 0.6 }, 1.05)

      // Stage 4 — Top platform descends into position
      masterTl.to(
        topLayer.group.position,
        { y: topLayer.targetY, duration: 1.0, ease: 'power3.out' },
        1.22,
      )
      masterTl.to(
        topLayer.glassMat,
        { opacity: topLayer.targetGlassOpacity, duration: 0.8, ease: 'power2.out' },
        1.26,
      )
      masterTl.to(topLayer.gridMat, { opacity: 0.82, duration: 0.7 }, 1.35)
      masterTl.to(
        topLayer.edgeMat,
        { opacity: topLayer.targetEdgeOpacity, duration: 0.7, ease: 'power2.inOut' },
        1.45,
      )
      masterTl.to(topLayer.haloMat, { opacity: topLayer.targetHaloOpacity, duration: 0.7 }, 1.48)
      masterTl.to(topLayer.cornerSpriteMat, { opacity: 0.92, duration: 0.65 }, 1.54)

      // Stage 5 — ARCHON A emblem descends above top platform and illuminates
      masterTl.to(
        emblemGroup.position,
        { y: emblemTargetY, duration: 0.85, ease: 'power3.out' },
        1.78,
      )
      masterTl.to(emblemGroup.scale, { x: 1, y: 1, z: 1, duration: 0.85, ease: 'power3.out' }, 1.78)
      masterTl.to(emblemMat, { opacity: 1, duration: 0.6, ease: 'power2.out' }, 1.8)
      masterTl.to(
        emblemMat,
        { emissiveIntensity: 1.1, duration: 0.75, ease: 'power2.inOut' },
        1.98,
      )
      masterTl.to(emblemAuraMat, { opacity: 0.68, duration: 0.75 }, 1.98)
      masterTl.to(emblemPointLight, { intensity: 1.85, duration: 0.75 }, 1.98)

      // Stage 6 — Final assembly: light pulse & connection points + callout labels
      masterTl.to(connectorMat, { opacity: 0.28, duration: 0.55 }, 2.28)
      masterTl.to(
        [bottomLayer.nodeMat, middleLayer.nodeMat, topLayer.nodeMat],
        { opacity: 0.92, duration: 0.45, stagger: 0.08 },
        2.3,
      )
      // Subtle synchronized light pulse wave up the 3 platforms
      masterTl.to(
        [bottomLayer.haloMat, middleLayer.haloMat, topLayer.haloMat],
        {
          opacity: 0.48,
          duration: 0.28,
          stagger: 0.1,
          yoyo: true,
          repeat: 1,
          ease: 'power2.inOut',
        },
        2.32,
      )

      if (labelDocumentRef.current) {
        masterTl.fromTo(
          labelDocumentRef.current,
          { opacity: 0, x: -8 },
          { opacity: 1, x: 0, duration: 0.45 },
          2.35,
        )
      }
      if (labelMapRef.current) {
        masterTl.fromTo(
          labelMapRef.current,
          { opacity: 0, x: -8 },
          { opacity: 1, x: 0, duration: 0.45 },
          2.45,
        )
      }
      if (labelAnalyzeRef.current) {
        masterTl.fromTo(
          labelAnalyzeRef.current,
          { opacity: 0, x: -8 },
          { opacity: 1, x: 0, duration: 0.45 },
          2.55,
        )
      }
    }

    // Animation render loop
    let rafId = 0
    const clock = new THREE.Clock()
    let frameCount = 0

    const animate = () => {
      rafId = requestAnimationFrame(animate)
      const elapsed = clock.getElapsedTime()

      if (!reducedMotion) {
        if (assemblyComplete) {
          // Near-imperceptible floating movement keeping consistent separation
          const bobBottom = Math.sin(elapsed * 0.72) * 0.022
          const bobMiddle = Math.sin(elapsed * 0.72 - 0.35) * 0.024
          const bobTop = Math.sin(elapsed * 0.72 - 0.7) * 0.026

          bottomLayer.group.position.y = bottomLayer.targetY + bobBottom
          middleLayer.group.position.y = middleLayer.targetY + bobMiddle
          topLayer.group.position.y = topLayer.targetY + bobTop
          emblemGroup.position.y = emblemTargetY + bobTop

          // Very gentle breathing light pulse
          emblemMat.emissiveIntensity = 1.0 + Math.sin(elapsed * 1.1) * 0.12
          emblemAuraMat.opacity = 0.62 + Math.sin(elapsed * 1.1) * 0.06
          floorPointLight.intensity = 2.4 + Math.sin(elapsed * 0.85) * 0.25
        }

        // Ultra-slow orbital drift
        orbit1.rotation.y = elapsed * 0.028
        orbit2.rotation.y = -elapsed * 0.021

        // Gentle particle drift around structure
        const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < particleCount; i++) {
          let py = posAttr.getY(i) + 0.0012 * pSpeeds[i]
          if (py > 1.35) py = -1.25
          posAttr.setY(i, py)
        }
        posAttr.needsUpdate = true
      }

      renderer!.render(scene, camera)

      // Update projected label positions smoothly (every frame during assembly, throttled slightly in idle)
      frameCount++
      if (!reducedMotion && (!assemblyComplete || frameCount % 2 === 0)) {
        updateLabelPositions()
      }
    }

    animate()

    const handleResize = () => {
      if (!container || !renderer) return
      const w = container.clientWidth || 1
      const h = container.clientHeight || 1
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
      updateLabelPositions()
    }

    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(container)

    return () => {
      cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      if (masterTl) masterTl.kill()

      disposableGeometries.forEach((g) => g.dispose())
      disposableMaterials.forEach((m) => m.dispose())
      disposableTextures.forEach((t) => t.dispose())

      if (renderer) {
        renderer.dispose()
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement)
        }
      }
    }
  }, [reducedMotion, compact, webglUnavailable])

  if (webglUnavailable) {
    return <ArchonFallbackSVG />
  }

  return (
    <div className="auth-3d-stage">
      {/* Stage 1 environment glow & orbital backdrop */}
      <div ref={envOverlayRef} className="auth-3d-env" style={{ opacity: reducedMotion ? 1 : 0 }} aria-hidden="true">
        <div className="auth-3d-ambient-floor" />
      </div>

      {/* Three.js WebGL Canvas Container */}
      <div ref={containerRef} className="auth-3d-canvas-wrap" aria-hidden="true" />

      {/* Crisp Reference Leader Labels tracked dynamically to the 3D layers (hidden in compact mobile view) */}
      {!compact && (
        <div className="auth-3d-labels" aria-hidden="true">
          <div
            ref={labelAnalyzeRef}
            className="auth-3d-label"
            style={{
              left: `${labels.analyze.x}px`,
              top: `${labels.analyze.y}px`,
              opacity: reducedMotion ? 1 : 0,
              visibility: labels.analyze.visible ? 'visible' : 'hidden',
            }}
          >
            <span className="auth-3d-leader" />
            <span className="auth-3d-dot" />
            <span className="auth-3d-text">Analyze</span>
          </div>

          <div
            ref={labelMapRef}
            className="auth-3d-label"
            style={{
              left: `${labels.map.x}px`,
              top: `${labels.map.y}px`,
              opacity: reducedMotion ? 1 : 0,
              visibility: labels.map.visible ? 'visible' : 'hidden',
            }}
          >
            <span className="auth-3d-leader" />
            <span className="auth-3d-dot" />
            <span className="auth-3d-text">Map</span>
          </div>

          <div
            ref={labelDocumentRef}
            className="auth-3d-label"
            style={{
              left: `${labels.document.x}px`,
              top: `${labels.document.y}px`,
              opacity: reducedMotion ? 1 : 0,
              visibility: labels.document.visible ? 'visible' : 'hidden',
            }}
          >
            <span className="auth-3d-leader" />
            <span className="auth-3d-dot" />
            <span className="auth-3d-text">Document</span>
          </div>
        </div>
      )}
    </div>
  )
})
