'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowUpRight, Blocks, ChevronRight, Code2, ExternalLink, ShieldCheck, Sparkles, Workflow } from 'lucide-react'
import { PublicClientContacts } from '@/components/public-client-contacts'
import { LoginTerminal } from '@/components/login-terminal'
import { parseLandingPortfolioProjects, type LandingPortfolioProject } from '@/lib/landing-portfolio'
import { createClient } from '@/lib/supabase/client'

const services = [
  { icon: Code2, title: 'Sites que convertem', description: 'Landing pages e sites institucionais rápidos, estratégicos e desenhados para transformar atenção em oportunidade.' },
  { icon: Workflow, title: 'Sistemas sob medida', description: 'Plataformas web e ferramentas internas que eliminam retrabalho e acompanham a operação real do seu negócio.' },
  { icon: Blocks, title: 'Automação e integrações', description: 'Conectamos suas ferramentas e automatizamos processos para sua equipe ganhar tempo e previsibilidade.' },
]

const portfolio: LandingPortfolioProject[] = [
  // {
  //   title: 'Nome do projeto',
  //   category: 'Web app',
  //   description: 'O que o projeto resolve e qual foi o resultado.',
  //   preview: '/portfolio/projeto.gif',
  //   repositoryUrl: 'https://github.com/seu-usuario/seu-repositorio',
  //   liveUrl: 'https://seu-projeto.com',
  //   technologies: ['Next.js', 'TypeScript'],
  // },
]

export function PublicLanding() {
  const [portfolioProjects, setPortfolioProjects] = useState(portfolio)

  useEffect(() => {
    let active = true

    async function loadPortfolio() {
      const { data, error } = await createClient()
        .from('landing_portfolio_settings')
        .select('projects')
        .eq('id', 1)
        .maybeSingle()

      if (!active) return
      if (error) {
        console.error('Landing portfolio load failed:', error.message)
        return
      }

      if (data) {
        const configuredProjects = parseLandingPortfolioProjects(data.projects)
        if (!configuredProjects) {
          console.error('Landing portfolio data has an invalid format.')
          return
        }
        if (configuredProjects.length > 0) setPortfolioProjects([...portfolio, ...configuredProjects])
      }
    }

    void loadPortfolio()
    return () => { active = false }
  }, [])

  return (
    <main className="landing-page relative min-h-screen overflow-x-clip overflow-y-hidden bg-[#07090d] text-slate-100">
      <LoginTerminal />
      <div className="landing-grid pointer-events-none absolute inset-0 opacity-70" />
      <div className="landing-orb landing-orb-one pointer-events-none absolute -right-40 top-0 size-[34rem] rounded-full blur-3xl" />
      <div className="landing-orb landing-orb-two pointer-events-none absolute left-[-18rem] top-[32rem] size-[30rem] rounded-full blur-3xl" />
      <div className="relative mx-auto max-w-7xl px-5 sm:px-8 lg:px-12">
        <header className="flex min-h-20 items-center justify-between gap-3 border-b border-white/[0.08] py-3">
          <Link href="/" aria-label="Codexa — início" className="flex items-center gap-3">
            <Image src="/codexa-logo.png" alt="Codexa" width={92} height={92} priority className="size-14 object-contain" />
            <span className="hidden border-l border-white/15 pl-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500 sm:block">Software house</span>
          </Link>
          <nav className="hidden items-center gap-7 text-xs text-slate-400 md:flex" aria-label="Navegação da página">
            <a href="#servicos" className="transition-colors hover:text-white">Serviços</a>
            <a href="#portfolio" className="transition-colors hover:text-white">Portfólio</a>
            <a href="#metodo" className="transition-colors hover:text-white">Nosso método</a>
          </nav>
          <a href="#contato" className="group inline-flex shrink-0 items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-3 py-2 text-[11px] font-semibold text-white transition hover:border-cyan-300/50 hover:bg-white/[0.08] sm:px-4 sm:text-xs">
            Vamos conversar <ArrowUpRight className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </a>
        </header>

        <section className="grid min-h-0 items-center gap-12 py-16 sm:py-20 lg:min-h-[650px] lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
          <div className="max-w-3xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/[0.06] px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.13em] text-cyan-200">
              <Sparkles className="size-3.5" /> Engenharia para negócios ambiciosos
            </div>
            <h1 className="max-w-4xl text-[2.65rem] font-semibold leading-[1.02] tracking-[-0.055em] text-white sm:text-7xl lg:text-[5.8rem]">Ideias fortes merecem uma presença <span className="landing-gradient-text">à altura.</span></h1>
            <p className="mt-8 max-w-xl text-base leading-7 text-slate-400 sm:text-lg">A Codexa cria sites, sistemas e automações que ajudam negócios ambiciosos a vender melhor, operar com clareza e crescer com tecnologia.</p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <a href="#contato" className="group inline-flex items-center gap-3 rounded-full bg-cyan-300 px-5 py-3 text-sm font-semibold text-[#071016] transition hover:bg-cyan-200">Comece um projeto <ArrowUpRight className="size-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></a>
              <a href="#portfolio" className="inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-medium text-slate-300 transition hover:text-white">Ver portfólio <ChevronRight className="size-4" /></a>
            </div>
            <div className="mt-14 flex flex-wrap gap-x-8 gap-y-3 text-[11px] uppercase tracking-[0.13em] text-slate-500"><span className="flex items-center gap-2"><span className="size-1.5 rounded-full bg-emerald-300" /> Produto e operação</span><span>Brasil · remoto</span><span>Desde 2020</span></div>
          </div>

          <div className="relative mx-auto w-full max-w-[31rem] lg:ml-auto">
            <div className="absolute -inset-10 rounded-full bg-cyan-300/10 blur-3xl" />
            <div className="relative grid gap-3 sm:grid-cols-2">
              <div className="rounded-3xl border border-cyan-300/25 bg-gradient-to-br from-cyan-300/[0.16] to-white/[0.03] p-6 shadow-2xl shadow-cyan-950/30">
                <Code2 className="size-6 text-cyan-200" />
                <p className="mt-10 text-xs font-semibold uppercase tracking-[0.16em] text-cyan-100 sm:mt-16">Web design</p>
                <p className="mt-3 text-xl font-semibold leading-tight text-white">Uma presença digital que trabalha por você.</p>
              </div>
              <div className="mt-8 rounded-3xl border border-violet-300/20 bg-gradient-to-br from-violet-300/[0.15] to-white/[0.03] p-6 sm:mt-16">
                <Workflow className="size-6 text-violet-200" />
                <p className="mt-16 text-xs font-semibold uppercase tracking-[0.16em] text-violet-100">Tecnologia sob medida</p>
                <p className="mt-3 text-xl font-semibold leading-tight text-white">Processos mais simples, negócios mais fortes.</p>
              </div>
              <div className="rounded-3xl border border-emerald-300/20 bg-gradient-to-br from-emerald-300/[0.12] to-white/[0.03] p-6 sm:col-span-2">
                <div className="flex items-center justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-200">Do conceito à entrega</p><p className="mt-2 text-sm text-slate-300">Estratégia, design e código em um só time.</p></div><ShieldCheck className="size-7 shrink-0 text-emerald-200" /></div>
              </div>
            </div>
          </div>
        </section>

        <section id="servicos" className="scroll-mt-20 border-t border-white/[0.08] py-24"><div className="grid gap-12 lg:grid-cols-[0.75fr_1.25fr]"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">O que fazemos</p><h2 className="mt-4 max-w-md text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">Da primeira ideia à operação que sustenta o crescimento.</h2></div><div className="grid gap-3 sm:grid-cols-3">{services.map((service) => { const Icon = service.icon; return <article key={service.title} className="group rounded-2xl border border-white/10 bg-white/[0.025] p-5 transition hover:-translate-y-1 hover:border-cyan-300/30 hover:bg-white/[0.05]"><Icon className="size-5 text-cyan-300" /><h3 className="mt-12 text-sm font-semibold text-white">{service.title}</h3><p className="mt-3 text-xs leading-5 text-slate-500">{service.description}</p></article> })}</div></div></section>

        <section id="portfolio" className="scroll-mt-20 border-y border-white/[0.08] py-24">
          <div className="flex flex-col justify-between gap-8 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Portfólio</p>
              <h2 className="mt-4 max-w-2xl text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">Projetos que tiram negócios do lugar.</h2>
            </div>
            <p className="max-w-sm text-sm leading-6 text-slate-500">Conheça alguns projetos, veja como foram construídos e explore cada resultado de perto.</p>
          </div>
          {portfolioProjects.length > 0 ? (
            <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {portfolioProjects.map((project, index) => (
                <article key={project.title} className="group overflow-hidden rounded-2xl border border-white/10 bg-white/[0.025] transition hover:-translate-y-1 hover:border-cyan-300/35 hover:bg-white/[0.04]">
                  <div className="relative aspect-[16/10] overflow-hidden border-b border-white/10 bg-gradient-to-br from-cyan-300/15 via-[#101722] to-violet-400/10">
                    {project.preview ? (
                      <Image src={project.preview} alt={`Prévia do projeto ${project.title}`} fill unoptimized sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover transition duration-500 group-hover:scale-[1.03]" />
                    ) : (
                      <div className="absolute inset-0 grid place-items-center">
                        <div className="flex size-16 items-center justify-center rounded-2xl border border-white/10 bg-[#0b1119]/70 shadow-xl">
                          <Code2 className="size-7 text-cyan-200" />
                        </div>
                      </div>
                    )}
                    <span className="absolute left-4 top-4 rounded-full border border-white/15 bg-[#07090d]/75 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-cyan-100 backdrop-blur">{project.category}</span>
                  </div>
                  <div className="p-5">
                    <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">Projeto {String(index + 1).padStart(2, '0')}</span>
                    <h3 className="mt-2 text-lg font-semibold leading-tight text-white">{project.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-slate-400">{project.description}</p>
                    {project.technologies && project.technologies.length > 0 && (
                      <ul className="mt-4 flex flex-wrap gap-2" aria-label={`Tecnologias usadas em ${project.title}`}>
                        {project.technologies.map((technology) => <li key={technology} className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-slate-400">{technology}</li>)}
                      </ul>
                    )}
                    {(project.repositoryUrl || project.liveUrl) && (
                      <div className="mt-5 flex flex-wrap gap-2 border-t border-white/[0.08] pt-4">
                        {project.repositoryUrl && <a href={project.repositoryUrl} target="_blank" rel="noopener noreferrer" aria-label={`Ver código de ${project.title} no GitHub`} className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-white/25 hover:text-white"><Code2 className="size-3.5" /> Código</a>}
                        {project.liveUrl && <a href={project.liveUrl} target="_blank" rel="noopener noreferrer" aria-label={`Abrir demonstração de ${project.title}`} className="inline-flex items-center gap-2 rounded-full bg-cyan-300 px-3 py-2 text-xs font-semibold text-[#071016] transition hover:bg-cyan-200">Ver projeto <ExternalLink className="size-3.5" /></a>}
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-12 overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-cyan-300/[0.08] via-white/[0.025] to-violet-300/[0.07] p-8 sm:p-12">
              <div className="mx-auto max-w-xl text-center">
                <div className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-cyan-200/20 bg-cyan-200/[0.08]">
                  <Code2 className="size-6 text-cyan-200" />
                </div>
                <h3 className="mt-5 text-xl font-semibold text-white sm:text-2xl">Seu próximo projeto pode estar aqui.</h3>
                <p className="mt-3 text-sm leading-6 text-slate-400">Estamos preparando esta vitrine. Em breve, você poderá explorar nossos projetos, ver prévias e acessar o código e as demonstrações.</p>
                <a href="#contato" className="mt-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-white transition hover:border-cyan-300/40 hover:bg-white/[0.08]">Vamos criar algo juntos <ArrowUpRight className="size-3.5" /></a>
              </div>
            </div>
          )}
        </section>

        <PublicClientContacts />

        <section id="metodo" className="scroll-mt-20 py-24"><div className="flex flex-col justify-between gap-8 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Como trabalhamos</p><h2 className="mt-4 text-3xl font-semibold tracking-[-0.04em] text-white sm:text-5xl">Pensar. Construir. Evoluir.</h2></div><p className="max-w-sm text-sm leading-6 text-slate-500">Times enxutos, decisões claras e tecnologia que acompanha o ritmo real do negócio.</p></div><div className="mt-12 grid gap-5 border-t border-white/10 pt-6 sm:grid-cols-3">{['01 / Descoberta', '02 / Construção', '03 / Evolução'].map((step, index) => <div key={step}><span className="text-xs font-medium text-cyan-300">{step}</span><p className="mt-5 text-lg font-medium text-white">{['Encontramos o que importa.', 'Entregamos valor em ciclos.', 'Medimos e melhoramos sempre.'][index]}</p><p className="mt-3 text-sm leading-6 text-slate-500">{['Estratégia e produto alinhados ao objetivo certo.', 'Código limpo, feedback rápido e operação visível.', 'A próxima versão começa com o que aprendemos.'][index]}</p></div>)}</div></section>

        <footer className="flex flex-col gap-5 border-t border-white/[0.08] py-8 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-center gap-3"><Image src="/codexa-logo.png" alt="Codexa" width={52} height={52} className="size-8 object-contain" /><span>Codexa · Software house</span></div><span>© 2026 Codexa. Tecnologia com direção.</span></footer>
      </div>
    </main>
  )
}
