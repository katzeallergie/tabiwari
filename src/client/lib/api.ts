import type { Area, Category, Expense, Tag } from '@shared/types'
import { device } from './push'

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export const UNAUTHORIZED_EVENT = 'tabiwari:unauthorized'

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    // 端末 ID があれば付ける（その端末の所有者が「操作者」になる）
    const deviceId = device.peek()
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'tabiwari',
        ...(deviceId ? { 'x-device-id': deviceId } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'NETWORK', '通信に失敗しました。電波の良い場所でもう一度お試しください')
  }
  if (!res.ok) {
    let code = 'ERROR'
    let message = `エラーが発生しました (${res.status})`
    try {
      const j = (await res.json()) as { error?: { code?: string; message?: string } }
      if (j.error?.code) code = j.error.code
      if (j.error?.message) message = j.error.message
    } catch {
      /* ignore */
    }
    if (res.status === 401 && code === 'UNAUTHORIZED') window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
    throw new ApiError(res.status, code, message)
  }
  return (await res.json()) as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
}

// ---- 分類（エリア・カテゴリ・タグ）----
// 作成はクライアント生成のUUIDで冪等（通信失敗時は同じIDで再送してよい）。

export type AreaCreate =
  | { kind: 'country'; name: string; flag: string; note?: string | null }
  | { kind: 'city'; parentId: string; name: string; note?: string | null }
  | { kind: 'common' }

export interface ClassifyRequest {
  ids: string[]
  /** 省略=変更なし / null=解除 */
  areaId?: string | null
  categoryId?: string
  addTagIds?: string[]
  removeTagIds?: string[]
}

export const classificationApi = {
  createArea: (id: string, input: AreaCreate) => api.post<Area>('/api/areas', { id, ...input }),
  updateArea: (id: string, patch: { name?: string; flag?: string | null; note?: string | null }) => api.put<Area>(`/api/areas/${id}`, patch),
  setAreaArchived: (id: string, archived: boolean) => api.put<Area>(`/api/areas/${id}/archive`, { archived }),
  reorderAreas: (ids: string[]) => api.put<{ ok: true }>('/api/areas/reorder', { ids }),

  createCategory: (id: string, input: { name: string; emoji?: string | null; color?: string | null }) =>
    api.post<Category>('/api/categories', { id, ...input }),
  updateCategory: (id: string, patch: { name?: string; emoji?: string | null; color?: string }) => api.put<Category>(`/api/categories/${id}`, patch),
  setCategoryArchived: (id: string, archived: boolean) => api.put<Category>(`/api/categories/${id}/archive`, { archived }),
  reorderCategories: (ids: string[]) => api.put<{ ok: true }>('/api/categories/reorder', { ids }),

  createTag: (id: string, input: { name: string; emoji?: string | null }) => api.post<Tag>('/api/tags', { id, ...input }),
  updateTag: (id: string, patch: { name?: string; emoji?: string | null }) => api.put<Tag>(`/api/tags/${id}`, patch),
  setTagArchived: (id: string, archived: boolean) => api.put<Tag>(`/api/tags/${id}/archive`, { archived }),
  reorderTags: (ids: string[]) => api.put<{ ok: true }>('/api/tags/reorder', { ids }),

  classify: (req: ClassifyRequest) => api.post<{ expenses: Expense[] }>('/api/expenses/classify', req),
}
