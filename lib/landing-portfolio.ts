export type LandingPortfolioProject = {
  title: string
  category: string
  description: string
  preview?: string
  repositoryUrl?: string
  liveUrl?: string
  technologies?: string[]
}

export function isSafeLandingPortfolioUrl(value: string): boolean {
  try {
    const protocol = new URL(value).protocol
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

function isValidPreview(value: string): boolean {
  return (value.startsWith('/') && !value.startsWith('//')) || isSafeLandingPortfolioUrl(value)
}

function isLandingPortfolioProject(value: unknown): value is LandingPortfolioProject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  if (!('title' in value) || !('category' in value) || !('description' in value)) return false
  if (typeof value.title !== 'string' || typeof value.category !== 'string' || typeof value.description !== 'string') return false
  if ('preview' in value && value.preview !== undefined && (typeof value.preview !== 'string' || !isValidPreview(value.preview))) return false
  if ('repositoryUrl' in value && value.repositoryUrl !== undefined && (typeof value.repositoryUrl !== 'string' || !isSafeLandingPortfolioUrl(value.repositoryUrl))) return false
  if ('liveUrl' in value && value.liveUrl !== undefined && (typeof value.liveUrl !== 'string' || !isSafeLandingPortfolioUrl(value.liveUrl))) return false
  return !('technologies' in value) || value.technologies === undefined || (
    Array.isArray(value.technologies) && value.technologies.every((technology) => typeof technology === 'string')
  )
}

export function parseLandingPortfolioProjects(value: unknown): LandingPortfolioProject[] | null {
  if (!Array.isArray(value) || !value.every(isLandingPortfolioProject)) return null
  return value
}
