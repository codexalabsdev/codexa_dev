'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { Plus, Save, Trash2 } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { isSafeLandingPortfolioUrl, parseLandingPortfolioProjects, type LandingPortfolioProject } from '@/lib/landing-portfolio'

type ProjectDraft = {
  title: string
  category: string
  description: string
  preview: string
  repositoryUrl: string
  liveUrl: string
  technologies: string
}

function toDraft(project?: LandingPortfolioProject): ProjectDraft {
  return {
    title: project?.title ?? '',
    category: project?.category ?? '',
    description: project?.description ?? '',
    preview: project?.preview ?? '',
    repositoryUrl: project?.repositoryUrl ?? '',
    liveUrl: project?.liveUrl ?? '',
    technologies: project?.technologies?.join(', ') ?? '',
  }
}

const fieldClass = 'mt-2 w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-600 focus:border-blue-400 disabled:opacity-60'

export function LandingPortfolioSettings({ canEdit }: { canEdit: boolean }) {
  const [projects, setProjects] = useState<ProjectDraft[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function loadProjects() {
      const { data, error: loadError } = await createClient()
        .from('landing_portfolio_settings')
        .select('projects')
        .eq('id', 1)
        .maybeSingle()

      if (!active) return
      if (loadError) {
        setError(`Não foi possível carregar o portfólio: ${loadError.message}`)
      } else if (data) {
        const parsedProjects = parseLandingPortfolioProjects(data.projects)
        if (parsedProjects) {
          setProjects(parsedProjects.map(toDraft))
        } else {
          setError('Os dados salvos do portfólio estão em um formato inválido.')
        }
      }
      setLoading(false)
    }

    void loadProjects()
    return () => { active = false }
  }, [])

  function updateProject(index: number, field: keyof ProjectDraft, value: string) {
    setProjects((current) => current.map((project, projectIndex) => (
      projectIndex === index ? { ...project, [field]: value } : project
    )))
  }

  async function saveProjects(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canEdit || saving) return

    setSaving(true)
    setError('')
    setMessage('')

    const invalidUrl = projects.some((project) => (
      (project.preview.trim() && !project.preview.trim().startsWith('/') && !isSafeLandingPortfolioUrl(project.preview.trim()))
      || (project.preview.trim().startsWith('//'))
      || (project.repositoryUrl.trim() && !isSafeLandingPortfolioUrl(project.repositoryUrl.trim()))
      || (project.liveUrl.trim() && !isSafeLandingPortfolioUrl(project.liveUrl.trim()))
    ))
    if (invalidUrl) {
      setError('Use caminhos locais ou URLs HTTP/HTTPS válidas para as prévias e links.')
      setSaving(false)
      return
    }

    const savedProjects: LandingPortfolioProject[] = projects.map((project) => ({
      title: project.title.trim(),
      category: project.category.trim(),
      description: project.description.trim(),
      ...(project.preview.trim() ? { preview: project.preview.trim() } : {}),
      ...(project.repositoryUrl.trim() ? { repositoryUrl: project.repositoryUrl.trim() } : {}),
      ...(project.liveUrl.trim() ? { liveUrl: project.liveUrl.trim() } : {}),
      technologies: project.technologies.split(',').map((technology) => technology.trim()).filter(Boolean),
    }))

    const { error: saveError } = await createClient()
      .from('landing_portfolio_settings')
      .upsert({ id: 1, projects: savedProjects, updated_at: new Date().toISOString() }, { onConflict: 'id' })

    if (saveError) {
      setError(`Não foi possível salvar o portfólio: ${saveError.message}`)
    } else {
      setProjects(savedProjects.map(toDraft))
      setMessage('Portfólio salvo com sucesso.')
    }
    setSaving(false)
  }

  return <section className="mt-6 max-w-4xl rounded-xl border border-white/[0.07] bg-[#11161e] p-5">
    <header className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
      <div>
        <h2 className="text-sm font-semibold text-slate-200">Portfólio da landing page</h2>
        <p className="mt-1 text-xs leading-5 text-slate-500">Gerencie os projetos exibidos no site público. A prévia pode ser um caminho como /portfolio/projeto.gif.</p>
      </div>
      {canEdit && <button type="button" disabled={loading || saving} onClick={() => setProjects((current) => [...current, toDraft()])} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/5 disabled:opacity-50"><Plus className="size-4" />Adicionar projeto</button>}
    </header>

    {error && <p role="alert" className="mb-4 rounded-lg border border-rose-400/20 bg-rose-400/5 px-4 py-3 text-sm text-rose-200">{error}</p>}
    {loading ? <p className="py-6 text-sm text-slate-500">Carregando portfólio...</p> : (
      <form onSubmit={(event) => void saveProjects(event)} className="space-y-4">
        {projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-white/[0.1] p-6 text-center text-xs text-slate-500">Nenhum projeto configurado. Adicione um projeto para exibi-lo na landing page.</div>
        ) : projects.map((project, index) => (
          <article key={index} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-4">
            <header className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Projeto {String(index + 1).padStart(2, '0')}</h3>
              {canEdit && <button type="button" onClick={() => setProjects((current) => current.filter((_, projectIndex) => projectIndex !== index))} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-rose-300 transition hover:bg-rose-400/10" aria-label={`Remover projeto ${index + 1}`}><Trash2 className="size-3.5" />Remover</button>}
            </header>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs text-slate-500">Nome do projeto<input required disabled={!canEdit} value={project.title} onChange={(event) => updateProject(index, 'title', event.target.value)} className={fieldClass} placeholder="Ex.: Plataforma Codexa" /></label>
              <label className="text-xs text-slate-500">Categoria<input required disabled={!canEdit} value={project.category} onChange={(event) => updateProject(index, 'category', event.target.value)} className={fieldClass} placeholder="Ex.: Sistema web" /></label>
              <label className="text-xs text-slate-500 sm:col-span-2">Descrição<textarea required disabled={!canEdit} value={project.description} onChange={(event) => updateProject(index, 'description', event.target.value)} className={`${fieldClass} min-h-20 resize-y`} placeholder="O que o projeto resolve e qual foi o resultado." /></label>
              <label className="text-xs text-slate-500 sm:col-span-2">Caminho ou URL da prévia<input disabled={!canEdit} value={project.preview} onChange={(event) => updateProject(index, 'preview', event.target.value)} className={fieldClass} placeholder="/portfolio/meu-projeto.gif" /></label>
              <label className="text-xs text-slate-500">Link do repositório<input type="url" disabled={!canEdit} value={project.repositoryUrl} onChange={(event) => updateProject(index, 'repositoryUrl', event.target.value)} className={fieldClass} placeholder="https://github.com/usuario/projeto" /></label>
              <label className="text-xs text-slate-500">Link do projeto publicado<input type="url" disabled={!canEdit} value={project.liveUrl} onChange={(event) => updateProject(index, 'liveUrl', event.target.value)} className={fieldClass} placeholder="https://meu-projeto.com" /></label>
              <label className="text-xs text-slate-500 sm:col-span-2">Tecnologias <span className="text-slate-600">(separadas por vírgula)</span><input disabled={!canEdit} value={project.technologies} onChange={(event) => updateProject(index, 'technologies', event.target.value)} className={fieldClass} placeholder="Next.js, TypeScript, Supabase" /></label>
            </div>
          </article>
        ))}
        {canEdit && <div className="flex flex-col items-start gap-3 border-t border-white/[0.08] pt-4 sm:flex-row sm:items-center">
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-blue-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-400 disabled:opacity-50"><Save className="size-4" />{saving ? 'Salvando...' : 'Salvar portfólio'}</button>
          {message && <p role="status" className="text-xs text-emerald-400">{message}</p>}
        </div>}
      </form>
    )}
  </section>
}
