import { seedMemories } from './data'
import type { Memory } from './types'

const STORAGE_KEY = 'star-ferry.memories.v1'

export function loadMemories(): Memory[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return seedMemories

    const parsed: unknown = JSON.parse(saved)
    if (!Array.isArray(parsed)) return seedMemories

    return parsed.map(normalizeMemory).filter(isMemory)
  } catch {
    return seedMemories
  }
}

function normalizeMemory(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  const memory = value as Record<string, unknown>
  if (typeof memory.username === 'string' && memory.username.trim()) return value
  return { ...memory, username: '匿名旅人' }
}

export function saveMemories(memories: Memory[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(memories))
}

function isMemory(value: unknown): value is Memory {
  if (!value || typeof value !== 'object') return false
  const memory = value as Partial<Memory>
  return typeof memory.id === 'string'
    && typeof memory.userId === 'string'
    && typeof memory.username === 'string'
    && typeof memory.placeId === 'string'
    && typeof memory.latitude === 'number'
    && typeof memory.longitude === 'number'
    && typeof memory.placeName === 'string'
    && typeof memory.content === 'string'
    && typeof memory.memoryTime === 'string'
    && typeof memory.createdAt === 'string'
    && (memory.visibility === 'private' || memory.visibility === 'friends' || memory.visibility === 'public')
    && (memory.mediaType === undefined || memory.mediaType === 'image' || memory.mediaType === 'video' || memory.mediaType === 'audio')
    && (memory.mediaUrl === undefined || typeof memory.mediaUrl === 'string')
    && typeof memory.isLikedByMe === 'boolean'
}
