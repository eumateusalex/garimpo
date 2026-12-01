import js from '@eslint/js'

// Globais de Node escritas à mão: o pacote não depende de outro só para listá-las.
const globaisDeNode = {
  process: 'readonly',
  console: 'readonly',
  Buffer: 'readonly',
  URL: 'readonly',
  URLSearchParams: 'readonly',
  AbortController: 'readonly',
  AbortSignal: 'readonly',
  TextEncoder: 'readonly',
  TextDecoder: 'readonly',
  fetch: 'readonly',
  Response: 'readonly',
  Request: 'readonly',
  Headers: 'readonly',
  setTimeout: 'readonly',
  clearTimeout: 'readonly',
  setInterval: 'readonly',
  clearInterval: 'readonly',
  setImmediate: 'readonly',
  structuredClone: 'readonly',
  queueMicrotask: 'readonly'
}

export default [
  { ignores: ['coverage/', 'saida/', 'node_modules/'] },
  js.configs.recommended,
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: globaisDeNode
    }
  },
  {
    // A página da tela roda no navegador.
    files: ['src/app/tela/pagina/**/*.mjs'],
    languageOptions: {
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        matchMedia: 'readonly',
        getComputedStyle: 'readonly',
        EventSource: 'readonly',
        FormData: 'readonly',
        Intl: 'readonly',
        performance: 'readonly',
        requestAnimationFrame: 'readonly',
        cancelAnimationFrame: 'readonly',
        navigator: 'readonly',
        Notification: 'readonly',
        CSS: 'readonly',
        HTMLElement: 'readonly'
      }
    },
    rules: {
      // A página mostra dado de terceiro (nome, endereço, texto do site): todo texto entra como
      // texto, pelos nós do DOM, e nunca como HTML que o navegador interpreta.
      'no-restricted-properties': ['error',
        { property: 'innerHTML', message: 'monte o nó com el() e textContent: dado de terceiro nunca vira HTML' },
        { property: 'outerHTML', message: 'monte o nó com el() e textContent: dado de terceiro nunca vira HTML' },
        { property: 'insertAdjacentHTML', message: 'monte o nó com el() e insira com append: dado de terceiro nunca vira HTML' }
      ]
    }
  },
  {
    // Arquivo de código cabe numa leitura: acima disso, ele está fazendo coisa demais.
    files: ['src/**/*.mjs'],
    rules: {
      'max-lines': ['error', { max: 400 }]
    }
  }
]
