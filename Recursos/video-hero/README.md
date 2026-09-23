# Vídeo hero do site (Ghost)

Animação de fundo em loop, nas cores da marca (`#181715`, acento `#cc785c`),
mostrando uma **rede de contactos** com pulsos de "sinapse" e **cards fantasma**
de posts sendo "escritos" (referência ao ghostwriting).

## Arquivos

| Arquivo        | Descrição                                          |
| -------------- | -------------------------------------------------- |
| `hero-bg.webm` | 1280×720, VP9, 12 s, ~260 KB, loopável, sem áudio  |
| `hero-bg.mp4`  | Mesmo vídeo em H.264 (fallback p/ Safari/iOS)      |
| `scene.html`   | A cena animada (Canvas 2D determinístico)          |
| `render.mjs`   | Script que gera os vídeos a partir da cena         |

## Como regenerar / personalizar

```powershell
node Recursos/video-hero/render.mjs
```

Edite `scene.html` para mudar cor, número de partículas (`N`), velocidade,
duração (`DURATION`) etc. Rode `render.mjs` de novo para exportar.
Para abrir a cena no navegador e ver ao vivo: basta abrir `scene.html`.

## Como usar no site

Cole na seção hero de `apps/desktop/src/LandingPage.tsx`
(`<section className="sec sec-hero" id="topo">`):

```tsx
<div className="hero-video" aria-hidden="true">
  <video
    autoPlay
    muted
    loop
    playsInline
    preload="metadata"
    poster="/hero-bg-poster.png"
  >
    <source src="/videos/hero-bg.webm" type="video/webm" />
    <source src="/videos/hero-bg.mp4" type="video/mp4" />
  </video>
</div>
```

Copie os arquivos para a pasta pública do app (ex.:
`apps/desktop/public/videos/hero-bg.webm` e `hero-bg.mp4`).

CSS de posicionamento (adicione em `landing.css`):

```css
.landing .sec-hero { position: relative; overflow: hidden; }
.landing .hero-video {
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
}
.landing .hero-video video {
  width: 100%; height: 100%; object-fit: cover;
  opacity: 0.55; /* deixe o texto legível; ajuste à vontade */
}
.landing .sec-hero .wrap { position: relative; z-index: 1; }
@media (prefers-reduced-motion: reduce) {
  .landing .hero-video { display: none; }
}
```

> Dica de acessibilidade: respeite `prefers-reduced-motion` (mostrado acima) e
> mantenha o vídeo `muted` + `playsInline` para autoplay funcionar nos navegadores.
