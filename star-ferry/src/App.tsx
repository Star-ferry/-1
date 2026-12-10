import { useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, FormEvent, ReactNode, SetStateAction } from 'react'
import { loadBaiduMap } from './baiduMap'
import { CURRENT_USER_ID } from './data'
import { loadMemories, saveMemories } from './storage'
import type {
  AppView,
  BaiduMapInstance,
  BaiduMapNamespace,
  BaiduPoint,
  Memory,
  PlacePoint,
  Visibility,
} from './types'

const MAP_AK = import.meta.env.VITE_BAIDU_MAP_AK?.trim()
const DEFAULT_MAP_CENTER = { latitude: 36.0671, longitude: 120.3468 }

type MapStatus = 'loading' | 'ready' | 'missing-key' | 'failed'

function App() {
  const mapElementRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<BaiduMapInstance | null>(null)
  const savedViewRef = useRef<{ point: unknown; zoom: number } | null>(null)
  const callbacksRef = useRef<{
    onMarkerClick: (id: string) => void
    onMapClick: (latitude: number, longitude: number) => void
  }>({
    onMarkerClick: () => undefined,
    onMapClick: () => undefined,
  })

  const [memories, setMemories] = useState<Memory[]>(loadMemories)
  const [view, setView] = useState<AppView>('explore')
  const [previousView, setPreviousView] = useState<AppView>('explore')
  const [activeMemoryId, setActiveMemoryId] = useState<string | null>(null)
  const [mapStatus, setMapStatus] = useState<MapStatus>(MAP_AK ? 'loading' : 'missing-key')
  const [mapFailureMessage, setMapFailureMessage] = useState('')
  const [isPickingLocation, setIsPickingLocation] = useState(false)
  const [selectedPlace, setSelectedPlace] = useState<PlacePoint | null>(null)
  const [historyYear, setHistoryYear] = useState('all')
  const [showFeed, setShowFeed] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [activeRegion, setActiveRegion] = useState('市南区')
  const [toast, setToast] = useState('')

  const activeMemory = memories.find((memory) => memory.id === activeMemoryId) ?? null

  useEffect(() => {
    try {
      saveMemories(memories)
    } catch {
      setToast('浏览器存储空间不足，记忆尚未保存。')
    }
  }, [memories])

  useEffect(() => {
    if (!MAP_AK) return
    let isCancelled = false

    loadBaiduMap(MAP_AK)
      .then((sdk) => {
        if (isCancelled) return
        if (!mapElementRef.current) {
          setMapFailureMessage('地图容器没有就绪，请刷新页面重试。')
          setMapStatus('failed')
          return
        }
        if (mapInstanceRef.current) {
          setMapFailureMessage('')
          setMapStatus('ready')
          return
        }
        try {
          if (sdk.BMAP_COORD_GCJ02) sdk.coordType = sdk.BMAP_COORD_GCJ02
          const map = new sdk.Map(mapElementRef.current)
          map.centerAndZoom(
            new sdk.Point(DEFAULT_MAP_CENTER.longitude, DEFAULT_MAP_CENTER.latitude),
            13,
          )
          map.enableDragging()
          map.enableScrollWheelZoom(true)
          map.addEventListener('click', (event) => {
            const point = toLngLat(sdk, event.point)
            callbacksRef.current.onMapClick(point.lat, point.lng)
          })
          mapInstanceRef.current = map
          repairLegacyCoordinates(sdk)
          setMapFailureMessage('')
          setMapStatus('ready')
        } catch (error) {
          console.error('Baidu map initialization failed.', error)
          setMapFailureMessage('百度地图脚本已加载，但地图初始化失败。请检查浏览器控制台中的错误信息。')
          setMapStatus('failed')
        }
      })
      .catch((error: unknown) => {
        if (isCancelled) return
        setMapFailureMessage(error instanceof Error ? error.message : String(error))
        setMapStatus('failed')
      })

    return () => { isCancelled = true }
  }, [])

  useEffect(() => {
    callbacksRef.current.onMarkerClick = (id) => {
      rememberMapView()
      setActiveMemoryId(id)
      setShowFeed(false)
      setShowProfile(false)
      setView('detail')
      setIsPickingLocation(false)
    }
  }, [])

  useEffect(() => {
    callbacksRef.current.onMapClick = (latitude, longitude) => {
      if (!isPickingLocation) return
      rememberMapView()
      const nearestPlace = findNearestPlace(latitude, longitude, memories)
      const point: PlacePoint = nearestPlace
        ? {
            latitude: nearestPlace.latitude,
            longitude: nearestPlace.longitude,
            placeName: nearestPlace.placeName,
            placeId: nearestPlace.placeId,
          }
        : {
            latitude,
            longitude,
            placeName: '青岛的新地点',
            placeId: `place-${Date.now().toString(36)}`,
          }
      setSelectedPlace(point)
      suggestPlaceName(point, memories, setSelectedPlace)
      setIsPickingLocation(false)
      setView('compose')
    }
  }, [isPickingLocation, memories])

  useEffect(() => {
    const map = mapInstanceRef.current
    const sdk = window.BMapGL
    if (!map || !sdk) return

    map.clearOverlays()
    const visiblePlaces = groupMemoriesByPlace(memories)
    visiblePlaces.forEach((place) => {
      const memory = place.memories[0]
      const iconUrl = createStarIcon(memory.userId === CURRENT_USER_ID)
      const marker = new sdk.Marker(
        new sdk.Point(place.longitude, place.latitude),
        {
          icon: new sdk.Icon(iconUrl, new sdk.Size(34, 42), { anchor: new sdk.Size(17, 17) }),
          title: `${place.placeName} · ${place.memories.length} 条记忆`,
        },
      )
      marker.addEventListener('click', () => callbacksRef.current.onMarkerClick(memory.id))
      map.addOverlay(marker)
    })

    const geographicLabels = [
      { text: 'QINGDAO · 36°04′ N', longitude: 120.3468, latitude: 36.0671, offsetX: 0, offsetY: 0 },
      { text: '黄海  YELLOW SEA', longitude: 120.52, latitude: 35.99, offsetX: 0, offsetY: 0 },
    ]
    geographicLabels.forEach(({ text, longitude, latitude, offsetX, offsetY }) => {
      const label = new sdk.Label(text, {
        position: new sdk.Point(longitude, latitude),
        offset: new sdk.Size(offsetX, offsetY),
      })
      label.setStyle({
        color: 'rgba(75, 115, 131, 0.58)',
        border: 'none',
        backgroundColor: 'rgba(255, 255, 255, 0)',
        fontSize: text.startsWith('QINGDAO') ? '10px' : '9px',
        letterSpacing: '2px',
        padding: '0',
        whiteSpace: 'nowrap',
      })
      map.addOverlay(label)
    })
  }, [mapStatus, memories])

  useEffect(() => {
    if (!toast) return
    const timeoutId = window.setTimeout(() => setToast(''), 2800)
    return () => window.clearTimeout(timeoutId)
  }, [toast])

  const allYears = useMemo(() => {
    if (!activeMemory) return []
    return memories
      .filter((memory) => memory.placeId === activeMemory.placeId)
      .map((memory) => memory.memoryTime.slice(0, 4))
      .filter((year, index, years) => years.indexOf(year) === index)
      .sort((first, second) => Number(second) - Number(first))
  }, [activeMemory, memories])

  const historyMemories = useMemo(() => {
    if (!activeMemory) return []
    return memories
      .filter((memory) => memory.placeId === activeMemory.placeId)
      .filter((memory) => historyYear === 'all' || memory.memoryTime.startsWith(historyYear))
      .sort((first, second) => second.memoryTime.localeCompare(first.memoryTime))
  }, [activeMemory, historyYear, memories])

  /** 修正早期版本写入的墨卡托米制坐标，避免旧记忆落在错误位置。 */
  function repairLegacyCoordinates(sdk: BaiduMapNamespace) {
    if (typeof sdk.MercatorProjection !== 'function') return
    try {
      const projection = new sdk.MercatorProjection()
      setMemories((current) => {
        let changed = false
        const fixed = current.map((memory) => {
          if (memory.placeId === 'place-zhanqiao'
            && Math.abs(memory.latitude - 36.058479) < 0.00001
            && Math.abs(memory.longitude - 120.320447) < 0.00001) {
            changed = true
            return { ...memory, latitude: 36.0611, longitude: 120.3197 }
          }
          if (Math.abs(memory.latitude) <= 90 && Math.abs(memory.longitude) <= 180) return memory
          const converted = projection.mercatorToLngLat(new sdk.Point(memory.longitude, memory.latitude))
          if (!Number.isFinite(converted.lat) || !Number.isFinite(converted.lng)) return memory
          changed = true
          return { ...memory, latitude: converted.lat, longitude: converted.lng }
        })
        return changed ? fixed : current
      })
    } catch {
      // 旧数据无法转换时保持原样，不影响主流程
    }
  }

  function rememberMapView() {
    const map = mapInstanceRef.current
    if (!map || savedViewRef.current) return
    try {
      const point = map.getCenter()
      const zoom = map.getZoom()
      if (point && Number.isFinite(zoom)) savedViewRef.current = { point, zoom }
    } catch {
      // 地图尚未完全就绪时，跳过视角记录
    }
  }

  function restoreMapView() {
    const map = mapInstanceRef.current
    const saved = savedViewRef.current
    savedViewRef.current = null
    if (!map || !saved) return
    try {
      map.centerAndZoom(saved.point, saved.zoom)
    } catch {
      // 地图暂不可用时，忽略视角恢复
    }
  }

  function openComposer() {
    const center = activeMemory
      ? { latitude: activeMemory.latitude, longitude: activeMemory.longitude }
      : DEFAULT_MAP_CENTER
    const nearestPlace = findNearestPlace(center.latitude, center.longitude, memories)
    setSelectedPlace(nearestPlace
      ? {
          latitude: nearestPlace.latitude,
          longitude: nearestPlace.longitude,
          placeName: nearestPlace.placeName,
          placeId: nearestPlace.placeId,
        }
      : null)
    setPreviousView('detail')
    setView('compose')
  }

  function beginPlaceSelection() {
    rememberMapView()
    if (view === 'explore') setPreviousView('explore')
    setIsPickingLocation(true)
    setToast('点击地图选一个位置')
  }

  function publishMemory(content: string, memoryTime: string, visibility: Visibility, place: PlacePoint, media?: { type: Memory['mediaType']; url: string }) {
    const placeName = place.placeName.trim() || '青岛的新地点'
    const nearby = findNearestPlace(place.latitude, place.longitude, memories)
    const memory: Memory = {
      id: `memory-${crypto.randomUUID()}`,
      userId: CURRENT_USER_ID,
      username: '海盐汽水',
      placeId: place.placeId ?? nearby?.placeId ?? `place-${crypto.randomUUID()}`,
      latitude: place.latitude,
      longitude: place.longitude,
      placeName,
      content: content.trim(),
      ...(media ? { mediaType: media.type, mediaUrl: media.url } : {}),
      memoryTime,
      createdAt: new Date().toISOString(),
      visibility,
      isLikedByMe: false,
    }
    setMemories((current) => [memory, ...current])
    setActiveMemoryId(memory.id)
    setView('explore')
    setIsPickingLocation(false)
    setSelectedPlace(null)
    savedViewRef.current = null
    setToast('这段记忆已经留在地图上')
  }

  function deleteMemory(memoryId: string) {
    const memory = memories.find((item) => item.id === memoryId)
    if (!memory || memory.userId !== CURRENT_USER_ID) return
    if (!window.confirm(`确定删除「${memory.placeName}」的这段记忆吗？删除后无法恢复。`)) return
    setMemories((current) => current.filter((item) => item.id !== memoryId))
    setActiveMemoryId(null)
    setView('explore')
    setToast('这段记忆已删除')
  }

  function toggleLike(memoryId: string) {
    setMemories((current) => current.map((memory) => (
      memory.id === memoryId ? { ...memory, isLikedByMe: !memory.isLikedByMe } : memory
    )))
  }

  function openHistory() {
    if (!activeMemory) return
    setPreviousView('detail')
    setHistoryYear('all')
    setView('history')
  }

  function closePanel() {
    if (view === 'history') {
      setView(previousView)
      return
    }
    if (view === 'compose') {
      setIsPickingLocation(false)
      setView(previousView)
      if (previousView === 'explore') restoreMapView()
      return
    }
    setView('explore')
    restoreMapView()
  }

  function selectHistoryMemory(memory: Memory) {
    setActiveMemoryId(memory.id)
    setHistoryYear(memory.memoryTime.slice(0, 4))
    setView('detail')
    const sdk = window.BMapGL
    if (sdk) mapInstanceRef.current?.panTo(new sdk.Point(memory.longitude, memory.latitude))
  }

  return (
    <main className="app-shell">
      <div className="map-surface" ref={mapElementRef} aria-label="青岛记忆地图" />
      <div className="map-wash" />

      <header className="topbar">
        <a className="brand" href="#home" onClick={(event) => { event.preventDefault(); setView('explore') }}>
          <span className="brand-mark"><span /></span>
          <span className="brand-copy">
            <strong>STAR FERRY</strong>
            <small>QINGDAO MEMORY MAP</small>
          </span>
        </a>
        <div className="topbar-center">
          <span className="live-dot" />
          <span>青岛</span>
          <span className="topbar-divider" />
          <span className="muted">记忆航线</span>
        </div>
        <div className="profile-chip">
          <span className="avatar">盐</span>
          <span>海盐汽水</span>
          <span className="profile-status">旅人</span>
        </div>
      </header>

      <nav className="region-nav" aria-label="青岛区域">
        {['市南区', '市北区', '李沧区', '崂山区', '黄岛区', '城阳区', '即墨区', '西海岸'].map((region) => (
          <button key={region} className={activeRegion === region ? 'selected' : ''} onClick={() => setActiveRegion(region)}>{region}</button>
        ))}
      </nav>

      <section className="map-intro">
        <p className="eyebrow"><span className="eyebrow-line" /> PLACE-BASED MEMORY</p>
        <h1>让每段记忆<br />都有自己的坐标。</h1>
        <p className="intro-copy">沿着海岸，重新遇见那些<br />被时间留在这里的片刻。</p>
      </section>

      <div className="map-legend">
        <span><i className="legend-star" />记忆坐标</span>
        <span><i className="legend-line" />时间航线</span>
      </div>

      {isPickingLocation && (
        <div className="selection-banner">
          <span className="selection-pulse" />
          <span><strong>地图选点中</strong><small>点击地图，确定这段记忆发生的位置</small></span>
          <button onClick={() => setIsPickingLocation(false)}>取消</button>
        </div>
      )}

      {mapStatus !== 'ready' && (
        <div className={`map-status-card ${mapStatus}`}>
          <span className="status-orbit"><span /></span>
          <div>
            <strong>{mapStatus === 'missing-key' ? '连接你的地图' : mapStatus === 'failed' ? '地图暂时没有接通' : '正在连接百度地图'}</strong>
            <p>{mapStatus === 'missing-key'
              ? '在项目 .env.local 中配置浏览器端 AK 后，即可加载青岛地图。'
              : mapStatus === 'failed'
                ? '地图未能初始化。请检查 AK 类型、已启用服务和 Referer 白名单。'
                : '正在载入地图图层与地点坐标。'}</p>
            {mapStatus === 'missing-key' && <code>VITE_BAIDU_MAP_AK=你的 AK</code>}
            {mapStatus === 'failed' && <p className="map-failure-detail">{mapFailureMessage}</p>}
          </div>
        </div>
      )}

      <div className="map-credit">BAIDU MAP · WEBGL <span>·</span> 3D CITY</div>

      <div className="bottom-note"><span className="note-dot" />地图上的每颗星，都是一个人的真实片刻</div>

      <button className={`record-button ${isPickingLocation ? 'is-active' : ''} ${view !== 'explore' ? 'is-obscured' : ''}`} onClick={beginPlaceSelection}>
        <span className="record-plus"><Icon name="plus" /></span>
        <span><strong>{isPickingLocation ? '点击地图选位置' : '在这里留一句'}</strong><small>把一段记忆放回它发生的地方</small></span>
        <span className="record-arrow"><Icon name="arrow" /></span>
      </button>

      <div className="privacy-note"><Icon name="lock" /> 记忆保存在此浏览器</div>
      <div className="community-tools">
        <button onClick={() => { setShowFeed(true); setShowProfile(false) }}>记忆流</button>
        <button onClick={() => { setShowProfile(true); setShowFeed(false) }}>我的空间</button>
      </div>
      {showFeed && <section className="side-panel feed-panel"><PanelHeader eyebrow="MEMORIES AROUND QINGDAO" title="记忆流" onClose={() => setShowFeed(false)} /><div className="panel-body feed-list">{memories.filter((memory) => memory.visibility === 'public' || memory.userId === CURRENT_USER_ID).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((memory) => <button key={memory.id} className="feed-card" onClick={() => { setShowFeed(false); setActiveMemoryId(memory.id); setView('detail') }}><span className="mini-label">{memory.placeName} · {formatDate(memory.memoryTime)}</span><strong>{memory.username}</strong><span>{memory.content}</span></button>)}</div></section>}
      {showProfile && <section className="side-panel profile-panel"><PanelHeader eyebrow="YOUR MEMORY COLLECTION" title="我的空间" onClose={() => setShowProfile(false)} /><div className="panel-body"><div className="profile-summary"><span className="avatar">盐</span><div><strong>海盐汽水</strong><small>{memories.filter((memory) => memory.userId === CURRENT_USER_ID).length} 段记忆 · 保存在此浏览器</small></div></div>{memories.filter((memory) => memory.userId === CURRENT_USER_ID).map((memory) => <button key={memory.id} className="feed-card" onClick={() => { setShowProfile(false); setActiveMemoryId(memory.id); setView('detail') }}><span className="mini-label">{memory.placeName} · {formatDate(memory.memoryTime)}</span><span>{memory.content}</span></button>)}</div></section>}

      {view === 'detail' && activeMemory && (
        <DetailPanel
          memory={activeMemory}
          historyCount={memories.filter((memory) => memory.placeId === activeMemory.placeId).length}
          onClose={closePanel}
          onLike={() => toggleLike(activeMemory.id)}
          onHistory={openHistory}
          onNewMemory={openComposer}
          onDelete={() => deleteMemory(activeMemory.id)}
        />
      )}

      {view === 'compose' && (
        <ComposePanel
          place={selectedPlace}
          defaultTime={new Date().toISOString().slice(0, 10)}
          onClose={closePanel}
          onSelectPlace={beginPlaceSelection}
          onPublish={publishMemory}
          onPlaceChange={setSelectedPlace}
        />
      )}

      {view === 'history' && activeMemory && (
        <HistoryPanel
          activeMemory={activeMemory}
          memories={historyMemories}
          years={allYears}
          selectedYear={historyYear}
          onClose={closePanel}
          onYearChange={setHistoryYear}
          onSelectMemory={selectHistoryMemory}
        />
      )}

      {toast && <div className="toast"><span className="toast-star">✦</span>{toast}</div>}
      <div className="build-stamp">FIELD NOTES <span>01 / 03</span></div>
    </main>
  )
}

interface DetailPanelProps {
  memory: Memory
  historyCount: number
  onClose: () => void
  onLike: () => void
  onHistory: () => void
  onNewMemory: () => void
  onDelete: () => void
}

function DetailPanel({ memory, historyCount, onClose, onLike, onHistory, onNewMemory, onDelete }: DetailPanelProps) {
  const isOwnMemory = memory.userId === CURRENT_USER_ID
  return (
    <section className="side-panel detail-panel">
      <PanelHeader eyebrow="A MEMORY AT THIS PLACE" title="记忆详情" onClose={onClose} />
      <div className="panel-body">
        <div className="detail-place-lockup">
          <span className="place-symbol"><Icon name="pin" /></span>
          <div><span className="mini-label">记忆坐标</span><h2>{memory.placeName}</h2></div>
          <span className="visibility-pill"><Icon name={memory.visibility === 'private' ? 'lock' : 'globe'} />{memory.visibility === 'private' ? '仅自己' : memory.visibility === 'friends' ? '好友可见' : '公开'}</span>
        </div>
        <div className="detail-meta">
          <div><span className="mini-label">留下记忆的人</span><strong><span className="tiny-avatar">{memory.username.slice(0, 1)}</span>{memory.username}</strong></div>
          <div><span className="mini-label">记忆发生于</span><strong>{formatDate(memory.memoryTime)}</strong></div>
        </div>
        <article className="memory-quote"><span className="quote-mark">“</span><p>{memory.content}</p><span className="quote-mark quote-close">”</span></article>
        {memory.mediaUrl && <MediaPreview type={memory.mediaType ?? 'image'} url={memory.mediaUrl} />}
        <div className="detail-created"><span className="small-star">✦</span> 发布于 {formatDateTime(memory.createdAt)}</div>
        <div className="detail-actions">
          <button className={`like-button ${memory.isLikedByMe ? 'liked' : ''}`} onClick={onLike}>
            <Icon name="heart" />{memory.isLikedByMe ? '已喜欢' : '喜欢这段记忆'}
          </button>
          <button className="history-button" onClick={onHistory}><Icon name="clock" /><span>地点历史</span><b>{historyCount}</b><Icon name="chevron" /></button>
        </div>
        <div className="panel-footnote"><Icon name="lock" /> 这是本地原型，隐私范围仅用于模拟展示。</div>
        {isOwnMemory && <>
          <button className="soft-link" onClick={onNewMemory}><Icon name="plus" /> 在附近再留一段</button>
          <button className="delete-memory-button" onClick={onDelete}>删除这段记忆</button>
        </>}
      </div>
    </section>
  )
}

interface ComposePanelProps {
  place: PlacePoint | null
  defaultTime: string
  onClose: () => void
  onSelectPlace: () => void
  onPublish: (content: string, memoryTime: string, visibility: Visibility, place: PlacePoint, media?: { type: Memory['mediaType']; url: string }) => void
  onPlaceChange: (place: PlacePoint | null) => void
}

function ComposePanel({ place, defaultTime, onClose, onSelectPlace, onPublish, onPlaceChange }: ComposePanelProps) {
  const [content, setContent] = useState('')
  const [memoryTime, setMemoryTime] = useState(defaultTime)
  const [visibility, setVisibility] = useState<Visibility>('public')
  const [media, setMedia] = useState<{ type: NonNullable<Memory['mediaType']>; url: string; name: string } | null>(null)
  const [isPreviewing, setIsPreviewing] = useState(false)
  const [error, setError] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!place) {
      setError('先在地图上选一个地点。')
      return
    }
    if (content.trim().length < 3) {
      setError('多写几个字，让这段记忆留下来。')
      return
    }
    if (!isPreviewing) {
      setIsPreviewing(true)
      return
    }
    onPublish(content, memoryTime, visibility, place, media ? { type: media.type, url: media.url } : undefined)
  }

  function attachMedia(file?: File) {
    if (!file) return
    const type = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : null
    if (!type) { setError('请选择图片、视频或音频文件。'); return }
    if (file.size > 8 * 1024 * 1024) { setError('单个媒体文件不能超过 8 MB。'); return }
    const reader = new FileReader()
    reader.onload = () => setMedia({ type, url: String(reader.result), name: file.name })
    reader.readAsDataURL(file)
    setError('')
  }

  return (
    <section className="side-panel compose-panel">
      <PanelHeader eyebrow="LEAVE A MEMORY HERE" title="留下此刻" onClose={onClose} />
      <form className="panel-body compose-form" onSubmit={submit}>
        {isPreviewing && <div className="preview-banner"><strong>发布预览</strong><span>确认文字、地点和隐私范围无误后，再次点击即可保存。</span><button type="button" onClick={() => setIsPreviewing(false)}>返回编辑</button></div>}
        <div className="compose-step"><span>01</span><div><strong>确定一个地点</strong><small>记忆会和这个位置一起保存</small></div></div>
        <button type="button" className={`location-select ${place ? 'has-place' : ''}`} onClick={onSelectPlace}>
          <span className="location-icon"><Icon name="pin" /></span>
          <span className="location-copy"><small>记忆坐标</small><strong>{place?.placeName ?? '点击地图选择位置'}</strong>
            {place && <em>{place.latitude.toFixed(5)}° N · {place.longitude.toFixed(5)}° E</em>}
          </span>
          <Icon name="chevron" />
        </button>
        {place && <label className="field-label place-name-field">地点名称
          <input value={place.placeName} onChange={(event) => onPlaceChange({ ...place, placeName: event.target.value })} maxLength={40} />
        </label>}

        <div className="compose-step second-step"><span>02</span><div><strong>写下一段记忆</strong><small>只需要你想留下的话</small></div><span className="char-count">{content.length}/300</span></div>
        <label className="sr-only" htmlFor="memory-content">记忆内容</label>
        <textarea id="memory-content" value={content} onChange={(event) => setContent(event.target.value.slice(0, 300))} placeholder="那一天，发生了什么？" maxLength={300} autoFocus />

        <label className="media-upload">添加图片、视频或音频<input type="file" accept="image/*,video/*,audio/*" onChange={(event) => attachMedia(event.target.files?.[0])} /></label>
        {media && <div className="media-attached">已添加：{media.name}<button type="button" onClick={() => setMedia(null)}>移除</button></div>}
        {media && <MediaPreview type={media.type} url={media.url} />}

        {isPreviewing && <div className="publish-preview"><span className="mini-label">预览内容</span><p>{content}</p><small>{place?.placeName} · {visibility === 'private' ? '仅自己' : visibility === 'friends' ? '好友可见' : '公开'} · {memoryTime}</small></div>}

        <div className="compose-fields">
          <label className="field-label">记忆时间
            <input type="date" value={memoryTime} onChange={(event) => setMemoryTime(event.target.value)} required />
          </label>
          <fieldset className="visibility-field">
            <legend>谁能看见</legend>
            <div className="visibility-options">
              <button type="button" className={visibility === 'private' ? 'selected' : ''} onClick={() => setVisibility('private')}><Icon name="lock" />仅自己</button>
              <button type="button" className={visibility === 'friends' ? 'selected' : ''} onClick={() => setVisibility('friends')}><Icon name="globe" />好友可见</button>
              <button type="button" className={visibility === 'public' ? 'selected' : ''} onClick={() => setVisibility('public')}><Icon name="globe" />公开</button>
            </div>
          </fieldset>
        </div>
        {error && <p className="form-error">{error}</p>}
        <p className="local-only-note"><Icon name="lock" /> 当前版本仅保存在这台设备的浏览器中。</p>
        <button className="submit-memory" type="submit">{isPreviewing ? '确认保存' : '预览记忆'} <Icon name="arrow" /></button>
      </form>
    </section>
  )
}

interface HistoryPanelProps {
  activeMemory: Memory
  memories: Memory[]
  years: string[]
  selectedYear: string
  onClose: () => void
  onYearChange: (year: string) => void
  onSelectMemory: (memory: Memory) => void
}

function HistoryPanel({ activeMemory, memories, years, selectedYear, onClose, onYearChange, onSelectMemory }: HistoryPanelProps) {
  return (
    <section className="side-panel history-panel">
      <PanelHeader eyebrow="MEMORIES THROUGH TIME" title="地点历史" onClose={onClose} />
      <div className="panel-body history-body">
        <div className="history-place"><span className="place-symbol"><Icon name="pin" /></span><div><span className="mini-label">同一地点 · 不同时间</span><h2>{activeMemory.placeName}</h2></div><span className="history-total">{memories.length} 条</span></div>
        <div className="year-filter" aria-label="按年份筛选">
          <button className={selectedYear === 'all' ? 'selected' : ''} onClick={() => onYearChange('all')}>全部</button>
          {years.map((year) => <button key={year} className={selectedYear === year ? 'selected' : ''} onClick={() => onYearChange(year)}>{year}</button>)}
        </div>
        <div className="timeline-list">
          {memories.map((memory, index) => (
            <button className="timeline-item" key={memory.id} onClick={() => onSelectMemory(memory)}>
              <span className="timeline-rail"><i className={index === 0 ? 'current' : ''} /></span>
              <span className="timeline-date"><strong>{memory.memoryTime.slice(0, 4)}</strong><small>{formatMonthDay(memory.memoryTime)}</small></span>
              <span className="timeline-content"><strong>{memory.username}</strong><span>{memory.content}</span></span>
              <Icon name="chevron" />
            </button>
          ))}
          {memories.length === 0 && <div className="empty-state">这个年份还没有留下记忆。</div>}
        </div>
        <p className="history-footnote">地点坐标保持不变，切换年份即可阅读不同时间的记录。</p>
      </div>
    </section>
  )
}

function MediaPreview({ type, url }: { type: NonNullable<Memory['mediaType']>; url: string }) {
  if (type === 'image') return <img className="memory-media" src={url} alt="记忆附件" />
  if (type === 'video') return <video className="memory-media" src={url} controls />
  return <audio className="memory-audio" src={url} controls />
}

function PanelHeader({ eyebrow, title, onClose }: { eyebrow: string; title: string; onClose: () => void }) {
  return <header className="panel-header"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1></div><button onClick={onClose} aria-label="关闭面板"><Icon name="close" /></button></header>
}

/** GCJ-02 坐标模式下保留地图返回的经纬度；墨卡托米制值才执行还原。 */
function toLngLat(sdk: BaiduMapNamespace, point: BaiduPoint): BaiduPoint {
  if (Math.abs(point.lat) <= 90 && Math.abs(point.lng) <= 180) return point
  if (typeof sdk.MercatorProjection !== 'function') return point
  try {
    const projection = new sdk.MercatorProjection()
    const converted = projection.mercatorToLngLat(new sdk.Point(point.lng, point.lat))
    if (Number.isFinite(converted.lng) && Number.isFinite(converted.lat)) {
      return { lng: converted.lng, lat: converted.lat }
    }
  } catch {
    // 转换不可用时退回原始坐标，避免整条交互链路中断
  }
  return point
}

function findNearestPlace(latitude: number, longitude: number, memories: Memory[]): Memory | null {
  const nearest = memories.reduce<{ memory: Memory | null; distance: number }>((result, memory) => {
    const distance = distanceInMeters(latitude, longitude, memory.latitude, memory.longitude)
    return distance < result.distance ? { memory, distance } : result
  }, { memory: null, distance: 180 })
  return nearest.memory
}

function groupMemoriesByPlace(memories: Memory[]) {
  const groups = new Map<string, Memory[]>()
  memories.forEach((memory) => {
    const entries = groups.get(memory.placeId) ?? []
    entries.push(memory)
    groups.set(memory.placeId, entries)
  })
  return [...groups.entries()].map(([placeId, entries]) => ({
    placeId,
    memories: entries.sort((first, second) => second.memoryTime.localeCompare(first.memoryTime)),
    latitude: entries[0].latitude,
    longitude: entries[0].longitude,
    placeName: entries[0].placeName,
  }))
}

function distanceInMeters(firstLatitude: number, firstLongitude: number, secondLatitude: number, secondLongitude: number) {
  const radians = Math.PI / 180
  const latitudeDelta = (secondLatitude - firstLatitude) * radians
  const longitudeDelta = (secondLongitude - firstLongitude) * radians
  const value = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(firstLatitude * radians) * Math.cos(secondLatitude * radians) * Math.sin(longitudeDelta / 2) ** 2
  return 6371000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
}

function suggestPlaceName(
  place: PlacePoint,
  memories: Memory[],
  onChange: Dispatch<SetStateAction<PlacePoint | null>>,
) {
  const sdk = window.BMapGL
  if (!sdk?.Geocoder) return
  const geocoder = new sdk.Geocoder()
  geocoder.getLocation(new sdk.Point(place.longitude, place.latitude), (result) => {
    if (!result) return
    const nearby = findNearestPlace(place.latitude, place.longitude, memories)
    const streetName = result.addressComponents?.street?.trim() || result.addressComponents?.town?.trim() || ''
    const suggestion = nearby?.placeName?.trim() || streetName || result.address?.trim() || place.placeName
    onChange((current) => {
      if (!current || current.placeId !== place.placeId) return current
      if (current.placeName !== place.placeName) return current
      return { ...current, placeName: suggestion }
    })
  })
}

function createStarIcon(isCurrentUser: boolean) {
  const color = isCurrentUser ? '#d7faff' : '#a9dff0'
  const stroke = isCurrentUser ? '#5cbcd4' : '#78b9ce'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="44" viewBox="0 0 36 44"><ellipse cx="18" cy="40" rx="8" ry="2.5" fill="#6294a3" opacity=".16"/><path d="M18 2 21.7 13.7 33 18l-11.3 4.3L18 34l-3.7-11.7L3 18l11.3-4.3L18 2Z" fill="${color}" stroke="${stroke}" stroke-width="1.5"/><circle cx="18" cy="18" r="3.2" fill="white"/></svg>`
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(`${value}T00:00:00`))
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(value))
}

function formatMonthDay(value: string) {
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(new Date(`${value}T00:00:00`))
}

function Icon({ name }: { name: 'scope' | 'compass' | 'plus' | 'arrow' | 'lock' | 'globe' | 'heart' | 'clock' | 'chevron' | 'pin' | 'close' }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  const paths: Record<typeof name, ReactNode> = {
    scope: <><circle cx="12" cy="12" r="7.5" /><path d="M12 2v3M12 19v3M2 12h3m14 0h3" /><circle cx="12" cy="12" r="2" /></>,
    compass: <><circle cx="12" cy="12" r="9" /><path d="m15.8 8.2-2.1 5.5-5.5 2.1 2.1-5.5 5.5-2.1Z" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    arrow: <><path d="M4 12h15M13 5l7 7-7 7" /></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18" /></>,
    heart: <><path d="M20.8 8.8c0 5.4-8.8 10.2-8.8 10.2S3.2 14.2 3.2 8.8A4.7 4.7 0 0 1 12 6.1a4.7 4.7 0 0 1 8.8 2.7Z" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    chevron: <><path d="m9 18 6-6-6-6" /></>,
    pin: <><path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  }
  return <svg className={`icon icon-${name}`} viewBox="0 0 24 24" aria-hidden="true" {...common}>{paths[name]}</svg>
}

export default App
