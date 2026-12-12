<div align="center">

# 🔨 HΦSTO

### Forja de preços para impressão 3D

Calculadora de custos completa para serviços de impressão 3D — do filamento ao preço de venda, com perfis de impressora, controle de estoque, agenda de produção e orçamentos em PDF.

</div>

---

## ✨ Sobre

**HΦSTO** (lê-se *Hefesto*, o deus grego da forja) é um web app que transforma o cálculo de custos de impressão 3D em algo rápido, visual e confiável. Nasceu da modernização de uma velha planilha de Excel e virou uma ferramenta completa de precificação para makers e estúdios.

Os dados são salvos em um banco **SQLite local** (via Docker) e sincronizados automaticamente com o navegador.

## 🧮 Recursos

- **Calculadora de custos** (modo simples e detalhado) com cálculo ao vivo de:
  - Material, energia, depreciação, retorno do investimento, manutenção, provisão de falhas, acabamento
  - Mão de obra, modelagem, custos fixos rateados, consumíveis, embalagem e frete
  - Markup sobre o custo **ou** margem sobre a venda. No modo margem, a % é o lucro real que sobra depois da taxa do canal e do imposto
  - Canais de venda com faixas (Pix, cartão, Shopee, Mercado Livre), regimes tributários, cupons e descontos por lote
  - **Preço de equilíbrio** (o mínimo sem prejuízo) e **lucro por hora de máquina**, para comparar peças rápidas e lentas
  - **Pedido mínimo** por pedido e preço mínimo por peça
- **Perfis de impressora** — potência, valor, vida útil, payback, % de falhas, manutenção e **desgaste do bico por kg impresso**
- **3 formas de informar o filamento**: peso (g), comprimento (m) ou **leitura de G-code** (Cura, PrusaSlicer, OrcaSlicer, Bambu)
- **Visualização da peça** na câmara de impressão, gerada a partir das camadas do G-code
- **Gestão de filamentos** — marca, cor, densidade, diâmetro e **controle de estoque** por rolo com alerta de estoque baixo
- **Catálogo de produtos** — salve peças recorrentes e orce em 1 clique
- **Comparador lado a lado** — compare até 3 setups diferentes
- **Agenda de produção** — painel impressora × dia com carga de trabalho e alerta de sobrecarga
- **Gestão de clientes** com histórico de orçamentos por cliente
- **Histórico de orçamentos** e geração de **orçamento em PDF** com QR code
- **API REST completa** — automatize tudo que o app faz via HTTP
- **Multi-idioma** (Português / English) e **multi-moeda** (R$, US$, €, £) com formatação local
- **Temas e cor principal personalizáveis** (Console / Blueprint / Papel)
- **PWA** — instalável no celular, funciona offline
- **Responsivo** — funciona no desktop e no celular

## 🚀 Como usar

### Desenvolvimento local

```bash
git clone https://github.com/clevim/hphisto.git
cd hphisto

npm install      # instala dependências (inclui esbuild, React e Three para o build)
npm start        # roda o build do frontend e sobe o servidor
# acesse http://localhost:8080
```

`npm run dev` faz o mesmo com reinício automático do servidor. Depois de editar um `.jsx`, rode `npm run build` (ou reinicie o `dev`) para recompilar `public/dist/app.js`.

### Docker (recomendado para produção)

```bash
# copie e edite as variáveis de ambiente
cp .env.example .env

# suba o container (usa a imagem publicada no GHCR)
docker compose up -d
# acesse http://localhost:2346
```

Para parar:

```bash
docker compose down
```

> Os dados ficam no volume Docker `hfsto_data` e sobrevivem à recriação do container.

## 🔐 Variáveis de ambiente

Copie `.env.example` para `.env` e ajuste conforme necessário:

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `8080` (local) · `2346` (Docker) | Porta do servidor |
| `DB_PATH` | `./data/hphisto.db` | Caminho do banco SQLite (uploads ficam em `uploads/` ao lado) |
| `NODE_ENV` | — | `production` fecha a API para quem não está logado e ativa cookies `Secure` |
| `API_TOKEN` | _(vazio)_ | Token para clientes externos (`Authorization: Bearer`) e para criar usuários adicionais |
| `REQUIRE_TOKEN_FOR_FIRST_USER` | `false` | Se `true`, até o primeiro cadastro exige o `API_TOKEN` |
| `COOKIE_SECURE` | `true` em produção | Força (ou desliga) cookies `Secure` — desligue só se acessar sem HTTPS |
| `CORS_ORIGIN` | `*` | Origem permitida na API; em produção use o domínio exato |
| `TRUST_PROXY` | _(vazio)_ · `1` no compose | Quantos proxies confiar (necessário atrás de nginx/Traefik para o rate-limit ver o IP real) |
| `HFSTO_IMAGE` | `ghcr.io/clevim/hphisto:latest` | Imagem usada pelo `docker-compose.yml` (fixe uma versão, ex.: `:1.2.0`) |

**Como funciona o acesso:** o primeiro cadastro (`/cadastro`) cria a conta do dono, como administrador. Depois disso o cadastro público fecha. Novos usuários são criados em **Ajustes → Usuários** (ou com o `API_TOKEN`). Fora de produção, sem usuários e sem token, a API fica aberta para facilitar o desenvolvimento.

**Papéis:**

| Papel | Acesso |
|---|---|
| **Administrador** | Tudo: Financeiro, Ajustes, usuários, backups e integrações |
| **Operador** | Produção: pedidos, orçamentos, calculadora, agenda, clientes, catálogo, impressoras e filamentos. Não acessa Financeiro (despesas e DRE), Ajustes, usuários e backups, não vê as chaves de integração e não muda o endereço/chave MoonKobra das impressoras |

O servidor aplica as regras (não só a tela). Contas que existiam antes dos papéis viram administrador. O `API_TOKEN` tem acesso de administrador. O estúdio nunca fica sem administrador: o último não pode ser removido nem rebaixado, e quem é rebaixado tem as sessões encerradas.

**Esqueceu a senha?** Um administrador pode redefini-la em Ajustes → Usuários. Se ninguém consegue entrar, rode no servidor:

```bash
node server/reset-password.js voce@email.com            # gera uma senha nova e mostra na tela
node server/reset-password.js voce@email.com --admin    # idem, e torna a conta administradora
docker exec -it -u node hfsto node server/reset-password.js voce@email.com --admin   # no Docker
```

**Banco de dados:** cada coleção (impressoras, materiais, orçamentos, agenda, catálogo, clientes, despesas) tem sua tabela, uma linha por item. O item fica em JSON na coluna `data`, com `status`, `client_id`, `printer_id` e `material_id` indexados. Na primeira inicialização desta versão, o estado antigo (um JSON único em `kv.state`) é migrado sozinho e uma cópia fica em `kv.state_legacy_backup_<data>`. Se você voltar para uma versão antiga e depois atualizar de novo, o servidor usa a cópia mais recente e guarda a outra como backup. Para mudar de versão com segurança, faça antes um backup em Ajustes → Backup.

Gere um token seguro:

```bash
openssl rand -hex 32
```

## 🔌 API REST

A API expõe todas as operações do app via HTTP. A autenticação funciona em dois modos:

- **Browser**: cookie de sessão criado no login (`/api/auth/login`)
- **Cliente externo**: envie o header `Authorization: Bearer <API_TOKEN>`

Não exigem autenticação: `/api/health`, `/api/auth/*`, `/api/public/*`, `POST /api/orders` e `POST /api/orders/upload` (pedido pelo balcão), além do webhook do MoonKobra (protegido pelo secret).

Só administrador (operador recebe `403`): `/api/users`, `/api/expenses`, `PUT`/`PATCH /api/settings`, `/api/export`, `/api/import` e `/api/notify/test`. Para o operador, `GET /api/state` e `GET /api/settings` vêm sem despesas e com as chaves trocadas por um valor oculto. Num `PUT /api/state` de operador, mudanças em configurações e despesas são ignoradas e a resposta traz `ignored: [...]`.

#### Conta `/api/auth`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/auth/me` | Usuário atual |
| `POST` | `/api/auth/signup` | Cadastro (aberto só para o primeiro usuário) |
| `POST` | `/api/auth/login` | Login `{ email, password, remember }` |
| `POST` | `/api/auth/password` | Troca de senha (encerra as outras sessões) |
| `POST` | `/api/auth/logout` | Sair |

#### Usuários `/api/users`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/users` | Listar usuários (só administrador, como todas desta seção) |
| `POST` | `/api/users` | Criar `{ email, password, name, role }` (`role`: `admin` ou `operador`, padrão `operador`) |
| `PATCH` | `/api/users/:id` | Trocar o papel `{ role }` |
| `POST` | `/api/users/:id/password` | Redefinir a senha `{ password }` (encerra as sessões do usuário) |
| `DELETE` | `/api/users/:id` | Remover (não remove a si mesmo, o último usuário nem o último administrador) |

#### Pedidos `/api/orders`
| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/orders/upload` | Upload público do arquivo 3D (STL, 3MF, OBJ, G-code, ZIP — até 25 MB) |
| `POST` | `/api/orders` | Novo pedido público; devolve `os` e `trackUrl` (com a chave de acesso) |
| `GET` | `/api/orders` | Listar (`?status=`, `?limit=`, `?offset=`) |
| `PATCH` | `/api/orders/:id` | Atualizar status, pagamento, rastreio, prazo… |
| `GET` | `/api/orders/:id/file` | Baixar o arquivo enviado |
| `DELETE` | `/api/orders/:id` | Remover (apaga o arquivo) |

#### Portal público `/api/public`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/public/catalog` | Dados do estúdio, cores disponíveis e estimativa para o balcão |
| `GET` | `/api/public/storefront` | Vitrine com os produtos marcados como públicos |
| `GET` | `/api/public/track/:os?k=<chave>` | Rastreio. **Sem a chave mostra só o status**; com ela, detalhes, orçamento, telemetria |
| `GET` | `/api/public/track/:os/camera?k=<chave>` | Snapshot da câmera (se habilitado e em produção) |
| `GET` | `/api/public/quote/:token` | Orçamento para o cliente (sem custos internos) |
| `POST` | `/api/public/quote/:token/approve` | Cliente aprova |
| `POST` | `/api/public/quote/:token/reject` | Cliente recusa / pede ajuste `{ reason }` |

A chave de acesso do rastreio é o `publicToken` do pedido; os links gerados pelo painel e pela página de pedido já a incluem.

### Referência de endpoints

#### Estado completo
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/health` | Health check |
| `GET` | `/api/state` | Retorna o estado completo |
| `PUT` | `/api/state` | Substitui o estado completo |

#### Impressoras `/api/printers`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/printers` | Listar todas |
| `POST` | `/api/printers` | Criar |
| `GET` | `/api/printers/:id` | Buscar uma |
| `PUT` | `/api/printers/:id` | Atualizar |
| `DELETE` | `/api/printers/:id` | Remover |
| `POST` | `/api/printers/:id/duplicate` | Duplicar |

#### Materiais `/api/materials`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/materials` | Listar todos |
| `POST` | `/api/materials` | Criar |
| `GET` | `/api/materials/:id` | Buscar um |
| `PUT` | `/api/materials/:id` | Atualizar |
| `DELETE` | `/api/materials/:id` | Remover |
| `POST` | `/api/materials/:id/duplicate` | Duplicar |
| `POST` | `/api/materials/:id/consume` | Baixar estoque `{ "grams": 50 }` |
| `POST` | `/api/materials/:id/refill` | Repor um rolo |

#### Orçamentos `/api/quotes`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/quotes` | Listar todos (filtros: `?clientId=`) |
| `POST` | `/api/quotes` | Salvar orçamento |
| `GET` | `/api/quotes/:id` | Buscar um |
| `PUT` | `/api/quotes/:id` | Atualizar |
| `DELETE` | `/api/quotes/:id` | Remover |

#### Agenda `/api/jobs`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/jobs` | Listar todos (filtros: `?status=`, `?printerId=`) |
| `POST` | `/api/jobs` | Criar trabalho |
| `GET` | `/api/jobs/:id` | Buscar um |
| `PUT` | `/api/jobs/:id` | Atualizar |
| `DELETE` | `/api/jobs/:id` | Remover |
| `POST` | `/api/jobs/:id/complete` | Concluir + baixa automática de filamento |
| `POST` | `/api/jobs/:id/status` | Mudar status `{ "status": "printing" }` |

Valores válidos de `status`: `queued`, `printing`, `done`, `failed`.

#### Catálogo `/api/catalog`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/catalog` | Listar produtos |
| `POST` | `/api/catalog` | Criar produto |
| `GET` | `/api/catalog/:id` | Buscar um |
| `PUT` | `/api/catalog/:id` | Atualizar |
| `DELETE` | `/api/catalog/:id` | Remover |

#### Clientes `/api/clients`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/clients` | Listar todos |
| `POST` | `/api/clients` | Criar |
| `GET` | `/api/clients/:id` | Buscar um |
| `PUT` | `/api/clients/:id` | Atualizar |
| `DELETE` | `/api/clients/:id` | Remover (limpa vínculo nos orçamentos) |
| `GET` | `/api/clients/:id/quotes` | Orçamentos do cliente |

#### Despesas `/api/expenses`
CRUD completo (`GET`, `POST`, `GET /:id`, `PUT /:id`, `DELETE /:id`), usado pelo Financeiro/DRE.

#### Configurações `/api/settings`
| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/api/settings` | Retorna as configurações |
| `PATCH` | `/api/settings` | Atualiza parcialmente |
| `PUT` | `/api/settings` | Substitui completamente |

Os tipos são validados (números, textos, listas): um valor inválido devolve `400`.

#### Integrações
| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/notify/test` | Testa o alerta (Discord, Telegram `telegram://TOKEN@CHAT`, ntfy ou webhook) |
| `POST` | `/api/moonkobra/test` | Testa a conexão com o MoonKobra |
| `GET` | `/api/moonkobra/status` · `/files` · `/profiles` · `/history` · `/camera/snapshot` | Proxy para a impressora |
| `GET` | `/api/moonkobra/files/:fileId/import` | Importa um G-code da impressora |
| `POST` | `/api/moonkobra/print` | Envia um trabalho para imprimir |
| `POST` | `/api/integrations/moonkobra/webhook` | Eventos da impressora (header `X-Webhook-Secret` ou `?secret=`) |

#### Cálculo e backup
| Método | Rota | Descrição |
|---|---|---|
| `POST` | `/api/calc` | Calcula custo/preço sem salvar |
| `GET` | `/api/export` | Download do backup completo em JSON |
| `POST` | `/api/import` | Importa backup (`?mode=merge` para mesclar) |

### Exemplos com curl

```bash
TOKEN="seu-token-aqui"
BASE="http://localhost:2346"

# Listar materiais
curl -H "Authorization: Bearer $TOKEN" $BASE/api/materials

# Criar impressora
curl -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Ender 3","power":110,"value":1500,"lifespanYears":3}' \
  $BASE/api/printers

# Calcular preço de uma peça
curl -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "input": {
      "printerId": "prn_abc123",
      "materialId": "mat_xyz456",
      "weightG": 45,
      "timeHours": 3,
      "timeMinutes": 30,
      "margin": 80
    }
  }' \
  $BASE/api/calc

# Baixar backup
curl -H "Authorization: Bearer $TOKEN" $BASE/api/export -o backup.json

# Importar backup (mescla)
curl -X POST -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d @backup.json \
  "$BASE/api/import?mode=merge"
```

## 🛠️ Stack

- **React 18** + **JSX** compilado por `esbuild` em um único `public/dist/app.js` (`npm run build`)
- React, Three.js e o gerador de QR servidos localmente de `public/vendor/` (sem CDN)
- **Express** + **SQLite** (`better-sqlite3`) para persistência e API
- **CSS** com variáveis e `oklch` para o sistema de temas
- **Docker** + **volume** para deploy e persistência

## 📂 Estrutura

```
hphisto/
├── server.js                      → Express: rotas HTML, segurança, montagem da API
├── server/
│   ├── db.js                      → SQLite (uma tabela por coleção + users/sessions/orders, migração automática)
│   ├── roles.js                   → o que cada papel vê (segredos ocultos, financeiro)
│   ├── auth.js                    → senhas, sessões, rate-limit, middleware de auth
│   ├── settings.js                → validação das configurações
│   ├── reset-password.js          → CLI para redefinir senha
│   ├── stock.js                   → baixa de filamento e sincronização de pedidos
│   ├── notify.js                  → alertas (Discord, Telegram, ntfy, webhook)
│   └── routes/                    → auth, users, orders, public, state, resources, crud, moonkobra
├── public/                        → frontend estático
│   ├── index.html                 → app (painel do estúdio)
│   ├── Login.html · Cadastro.html → acesso
│   ├── Pedido.html                → balcão público de pedidos
│   ├── Acompanhar.html            → rastreio público do pedido
│   ├── Orcamento.html             → orçamento público (aprovar/recusar, PIX)
│   ├── Catalogo.html              → vitrine pública
│   ├── styles.css · sw.js · manifest.webmanifest · assets/
│   ├── dist/ · vendor/            → gerados pelo build (fora do git)
│   └── js/
│       ├── core/                  → lógica pura (calc, gcode, i18n, data, pix, nfc, extras)
│       ├── store/store.jsx        → estado global + sincronização com a API
│       ├── ui/                    → componentes base, visualização 3D, carretel
│       ├── screens/               → telas (calculadora, pedidos, agenda, financeiro…)
│       └── app/                   → shell, command palette, NFC, main.jsx
├── scripts/
│   ├── build.js                   → compila o JSX e copia as libs para vendor/
│   └── check-all.js               → sintaxe, JSX, build e assets (npm run check)
├── tests/                         → node:test (API, usuários, cálculo, G-code, PIX, settings)
├── docker/                        → entrypoint, nginx.conf, template ZimaOS
├── .github/workflows/             → CI e release automático
├── Dockerfile · docker-compose.yml · .env.example
└── README.md
```

## 🚀 Versões e imagem Docker (automático)

Cada push na `main` dispara o workflow **Release & Docker**:

1. roda `npm run check` e `npm test`;
2. calcula a próxima versão pelos commits desde a última tag ([Conventional Commits](https://www.conventionalcommits.org/pt-br/)):
   - `feat: …` → versão menor (`1.2.0` → `1.3.0`)
   - `fix: …`, `perf: …` e outros → patch (`1.2.0` → `1.2.1`)
   - `feat!: …` ou `BREAKING CHANGE:` no corpo → versão maior (`1.2.0` → `2.0.0`)
   - `[skip release]` na mensagem → não gera versão
3. cria a tag `vX.Y.Z` e a **GitHub Release** com as notas geradas automaticamente;
4. publica a imagem `ghcr.io/clevim/hphisto` (amd64 + arm64) com as tags `X.Y.Z`, `X.Y`, `latest` e `sha-…`.

A primeira release usa a versão do `package.json`. PRs e outros branches passam pelo workflow **CI Checks**.

## 🐳 Docker

```bash
# run (imagem do GHCR)
docker compose up -d

# atualizar para a última versão
docker compose pull && docker compose up -d

# build local da imagem
docker build -t hphisto:local .

# logs
docker compose logs -f

# parar
docker compose down

# backup do banco
docker run --rm -v hfsto_data:/data alpine \
  tar czf - /data/hphisto.db > backup-$(date +%F).tar.gz
```

## 📜 Licença

Distribuído sob a licença MIT. Veja `LICENSE` para mais detalhes.

---

<div align="center">

🔨 *Feito na forja* · **HΦSTO**

</div>
