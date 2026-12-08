/* i18n + formatação de moeda e interpolação */
window.I18N = (function () {
  const CURRENCIES = {
    BRL: { symbol: 'R$', code: 'BRL', locale: 'pt-BR' },
    USD: { symbol: '$', code: 'USD', locale: 'en-US' },
    EUR: { symbol: '€', code: 'EUR', locale: 'de-DE' },
    GBP: { symbol: '£', code: 'GBP', locale: 'en-GB' },
  };

  const STR = {
    pt: {
      nav_calc: 'Calculadora', nav_printers: 'Impressoras', nav_materials: 'Materiais',
      nav_history: 'Histórico', nav_settings: 'Ajustes', nav_orders: 'Pedidos',
      grp_main: 'Principal', grp_manage: 'Cadastros',
      app_title: 'HΦSTO', app_sub: 'forja de preços · impressão 3D',
      calc_title: 'Nova peça', calc_sub: 'calcule o custo e o preço de venda',
      mode_simple: 'Simples', mode_detailed: 'Detalhado',
      piece: 'Peça', piece_name: 'Nome da peça', quantity: 'Quantidade',
      printer: 'Impressora', material: 'Material / Filamento',
      filament: 'Filamento usado', by_weight: 'Peso (g)', by_length: 'Comprimento (m)', by_gcode: 'G-code',
      weight: 'Peso', length: 'Comprimento', est_weight: 'Peso estimado',
      print_time: 'Tempo de impressão', hours: 'h', minutes: 'min',
      gcode_drop: 'Solte o arquivo .gcode aqui', gcode_hint: 'lê peso, tempo, multicor e purga ACE do fatiador',
      gcode_loaded: 'G-code lido', gcode_clear: 'Trocar arquivo',
      production: 'Produção', energy: 'Energia', depreciation: 'Depreciação',
      investment: 'Retorno do investimento', maintenance: 'Manutenção',
      failure: 'Provisão de falhas', finishing: 'Acabamento', labor: 'Mão de obra',
      modeling: 'Modelagem 3D', overhead: 'Custos fixos (rateio)', consumables: 'Consumíveis',
      flush: 'Purga multicor (ACE)',
      addons: 'Extras e acabamento', add_consumable: 'Adicionar consumível',
      packaging: 'Embalagem', shipping: 'Frete', per_order: 'do pedido',
      price_block: 'Preço de venda', margin: 'Markup', real_margin: 'Margem real', card_fee: 'Taxa cartão/marketplace',
      cost: 'Custo', total_cost: 'Custo total', suggested: 'Preço sugerido',
      unit_price: 'Preço unitário', profit: 'Lucro', per_piece: 'por peça', total_for: 'total p/',
      breakdown: 'Composição do custo', save_quote: 'Salvar orçamento', update_quote: 'Atualizar orçamento', export_pdf: 'Exportar PDF',
      reset: 'Limpar', material_cost: 'Material',
      add_printer: 'Nova impressora', add_material: 'Novo material', edit: 'Editar', remove: 'Remover',
      duplicate: 'Duplicar', save: 'Salvar', cancel: 'Cancelar', confirm_del: 'Remover este item?',
      power: 'Potência', machine_value: 'Valor da máquina', lifespan: 'Vida útil (anos)',
      payback: 'Pagar em (meses)', hours_day: 'Horas/dia', days_month: 'Dias/mês',
      maint_pct: 'Manutenção %', fail_pct: 'Falhas %',
      model_label: 'Modelo', price_kg: 'Preço por kg', density: 'Densidade', diameter: 'Diâmetro', mat_type: 'Tipo',
      spool: 'Peso do rolo',
      history_title: 'Histórico de orçamentos', history_empty: 'Nenhum orçamento salvo ainda.',
      hist_open: 'Abrir', hist_load: 'Carregar na calculadora',
      settings_title: 'Ajustes', language: 'Idioma', currency: 'Moeda',
      energy_tariff: 'Tarifa de energia', labor_rate: 'Valor da mão de obra',
      monthly_overhead: 'Custos fixos mensais', overhead_hours: 'Horas produtivas/mês',
      default_margin: 'Markup padrão', finishing_pct: 'Acabamento % (s/ material)',
      finishing_hint: 'aplicado automaticamente no modo simples',
      sec_business: 'Negócio', sec_costs: 'Custos padrão', sec_pricing: 'Lucro e precificação',
      sec_appearance: 'Aparência', main_color: 'Cor principal', custom_color: 'Cor personalizada',
      theme: 'Tema', theme_console: 'Console', theme_blueprint: 'Blueprint', theme_paper: 'Papel', preview: 'Prévia',
      pricing_hint: 'aplicado por padrão em cada novo orçamento',
      quote_for: 'Orçamento para', client: 'Cliente', date: 'Data', valid: 'Validade',
      item: 'Item', qty: 'Qtd', subtotal: 'Subtotal', generated: 'Gerado com HΦSTO · forja de preços 3D',
      no_printer: 'Cadastre uma impressora primeiro', no_material: 'Cadastre um material primeiro',
      empty_calc: 'Preencha os dados da peça para ver o preço.',
      print_quote: 'Imprimir / Salvar PDF', back: 'Voltar', notes: 'Observações',
      saved_ok: 'Orçamento salvo!', updated_ok: 'Orçamento atualizado!', show_advanced: 'Mostrar custos avançados',
      stock_warn: 'Estoque insuficiente', stock_need: 'precisa', stock_have: 'restam', sell_eq: 'Preço de venda',
      add_hint_mat: 'clique no carretel vazio', add_sub_mat: 'carregar filamento',
      add_hint_prn: 'baia livre disponível', add_sub_prn: 'instalar máquina', add_sub_job: 'põe na esteira',
      farm_lanes: 'Máquinas', overbook: 'cheio', sched_hint: 'clique numa célula livre para agendar nessa impressora/dia',
      printing_cost: 'Imprimindo custo', standby: 'Em espera', layers_n: 'camadas', cost_items: 'custos',
      brand: 'Marca', color_name: 'Nome da cor', stock: 'Estoque', spools_n: 'Rolos',
      remaining: 'Restante', low_stock: 'Alerta de estoque baixo', low_stock_tag: 'Estoque baixo',
      sec_stock: 'Estoque', refill: 'Repor rolo', cost_per_spool: 'Custo do rolo',
      nfc_tag: 'NFC', nfc_gen: 'Gerar tag NFC', nfc_title: 'Tag NFC do filamento', nfc_ext_temp: 'Temp. extrusora', nfc_bed_temp: 'Temp. mesa',
      nfc_length: 'Comprimento total', nfc_write: 'Gravar na tag', nfc_dump: 'Dump de memória', copy_hex: 'Copiar hex', copied: 'Copiado!',
      nfc_regen: 'Gerar novo SKU', nfc_ready: 'Tag {fmt} pronta — escolha gravar, baixar ou copiar', nfc_approach: 'Aproxime a tag NFC...',
      nfc_written: 'Tag gravada com sucesso!', nfc_error: 'Falha ao gravar', nfc_unsupported: 'Web NFC indisponível neste navegador (use Chrome no Android para gravar). Você ainda pode baixar .bin ou copiar o hex.',
      nfc_brand_hint: 'o slicer sempre lê como Anycubic', nfc_note: 'Use tags NTAG213/215/216 · grave 2 tags por rolo (uma de cada lado do carretel).',
      sec_nfc: 'NFC / Tags', nfc_format: 'Formato da tag', nfc_custom: 'formato personalizado', nfc_payload: 'Conteúdo',
      nfc_default_fmt: 'Formato padrão', nfc_no_custom: 'Nenhum formato personalizado.', nfc_add_fmt: 'Novo formato', nfc_import_fmt: 'Importar formato',
      nfc_fmt_name: 'Nome do formato', nfc_template: 'Template', nfc_placeholders: 'Variáveis disponíveis (clique p/ inserir)',
      nfc_enabled: 'NFC habilitado', nfc_view_example: 'Ver exemplo de template', nfc_example: 'Exemplo de template', nfc_imported: 'Formato importado!', nfc_import_err: 'Arquivo inválido',
      nav_schedule: 'Agenda', schedule_title: 'Agenda de impressão', schedule_sub: 'acompanhe e agende os trabalhos',
      nav_dash: 'Painel', dash_title: 'Painel', dash_sub: 'visão geral do seu negócio',
      kpi_revenue: 'Confirmado (mês)', kpi_pipeline: 'Em orçamento', kpi_profit: 'Lucro do mês', kpi_quotes: 'Orçamentos no mês',
      kpi_jobs: 'Impressões agendadas', revenue_6m: 'Faturamento (6 meses)', stock_alerts: 'Alertas de estoque',
      recent_quotes: 'Orçamentos recentes', top_parts: 'Peças mais lucrativas', all_ok: 'Estoque em dia', new_quote: 'Novo orçamento',
      avg_margin: 'Margem média', total_all: 'Total acumulado', this_month: 'Este mês',
      add_job: 'Agendar impressão', job_title: 'Trabalho', job_date: 'Data', status: 'Status',
      st_queued: 'Agendado', st_printing: 'Imprimindo', st_done: 'Concluído', st_failed: 'Falhou',
      today: 'Hoje', upcoming: 'Próximos', no_jobs: 'Nenhuma impressão agendada.',
      est_hours: 'Horas estimadas', from_quote: 'Orçamento', none: 'Nenhum',
      mark_done: 'Concluir', deduct_stock: 'Dar baixa no filamento ao concluir',
      link_part: 'Peça a imprimir', link_manual: 'Avulso (sem orçamento)', no_quotes_hint: 'salve um orçamento na calculadora primeiro',
      scheduled_tag: 'Agendado', schedule_this: 'Agendar impressão', go_schedule: 'Ver na agenda',
      nav_catalog: 'Catálogo', catalog_title: 'Catálogo de produtos', catalog_sub: 'peças prontas para orçar em 1 clique',
      add_product: 'Novo produto', save_to_catalog: 'Salvar no catálogo', quote_product: 'Orçar', product_saved: 'Produto salvo no catálogo!',
      catalog_empty: 'Nenhum produto no catálogo ainda.', from_catalog: 'do catálogo', product_name: 'Nome do produto',
      nav_compare: 'Comparador', compare_title: 'Comparador de setups', compare_sub: 'mesma peça em até 3 configurações',
      compare_inline: 'Comparar impressora / material', compare_hint: 'informe o peso da peça para comparar', current_setup: 'Atual',
      add_setup: 'Adicionar setup', best: 'Melhor', cheapest: 'Mais barato', fastest: 'Mais rápido', setup_n: 'Setup',
      tiers_title: 'Tabela de preços', tier_retail: 'Varejo', tier_wholesale: 'Atacado', tier_reseller: 'Revenda',
      sec_tiers: 'Faixas de preço', sec_contact: 'Contato & Pix', sec_sound: 'Som e efeitos',
      contact_name: 'Nome / estúdio', contact_whats: 'WhatsApp (só números)', sound_on: 'Som de bigorna', forge_bar_s: 'Termômetro de forja',
      present_mode: 'Modo apresentação', exit_present: 'Sair', scan_quote: 'Aponte a câmera', forge_temp: 'Temperatura da forja',
      restock_title: 'Lista de reposição', restock_sub: 'filamentos abaixo do mínimo', buy_n: 'repor',
      replay: 'Rever impressão',
      cmd_placeholder: 'Buscar telas, materiais, orçamentos...', cmd_empty: 'Nada encontrado', cmd_go: 'Ir para', cmd_nav: 'navegar', cmd_open: 'abrir', cmd_jump: 'atalho',
      nav_clients: 'Clientes', crm: 'crm', add_client: 'Novo cliente', client_name: 'Nome', client_contact: 'Contato',
      clients_empty: 'Nenhum cliente cadastrado.', total_billed: 'faturado', no_client: 'Sem cliente',
      sec_backup: 'Backup e dados', backup_export: 'Exportar backup', backup_import: 'Importar backup',
      backup_replace: 'Substituir tudo', backup_merge: 'Mesclar', backup_ok: 'Backup restaurado!', backup_err: 'Arquivo inválido',
      backup_hint: 'baixe um .json com tudo (materiais, impressoras, histórico, clientes, pedidos, ajustes)', danger_zone: 'Zona de risco', wipe_all: 'Apagar tudo', wipe_confirm: 'Apagar TODOS os dados? Isso não pode ser desfeito.',
      st_quote_draft: 'Rascunho', st_quote_sent: 'Enviado', st_quote_approved: 'Aprovado', st_quote_rejected: 'Recusado', st_quote_expired: 'Expirado', quote_status: 'Status',
      orders_title: 'Pedidos e Atendimento', orders_sub: 'funil do balcão à entrega',
      sales_channel: 'Canal de venda', tax_regime: 'Imposto / NF', per_plate: 'Peças na mesa',
      urgency_opt: 'Urgência', coupon: 'Cupom', total_override: 'Preço fechado (manual)',
      fees_taxes: 'Taxas & impostos', quote_thanks: 'OBRIGADO!',
      more: 'Mais', reserved: 'reservado', available_stock: 'disponível',
      moonkobra_title: 'Integração MoonKobra', moonkobra_import: 'Importar do MoonKobra',
      moonkobra_print: 'Imprimir no MoonKobra',
      nav_finance: 'Financeiro', finance_title: 'Financeiro & DRE', finance_sub: 'contas, despesas e margem real',
    },
    en: {
      nav_calc: 'Calculator', nav_printers: 'Printers', nav_materials: 'Materials',
      nav_history: 'History', nav_settings: 'Settings', nav_orders: 'Orders',
      grp_main: 'Main', grp_manage: 'Records',
      app_title: 'HΦSTO', app_sub: 'the 3D pricing forge',
      calc_title: 'New part', calc_sub: 'calculate cost and selling price',
      mode_simple: 'Simple', mode_detailed: 'Detailed',
      piece: 'Part', piece_name: 'Part name', quantity: 'Quantity',
      printer: 'Printer', material: 'Material / Filament',
      filament: 'Filament used', by_weight: 'Weight (g)', by_length: 'Length (m)', by_gcode: 'G-code',
      weight: 'Weight', length: 'Length', est_weight: 'Estimated weight',
      print_time: 'Print time', hours: 'h', minutes: 'min',
      gcode_drop: 'Drop .gcode file here', gcode_hint: 'reads weight, time, multicolor and ACE purge',
      gcode_loaded: 'G-code parsed', gcode_clear: 'Change file',
      production: 'Production', energy: 'Energy', depreciation: 'Depreciation',
      investment: 'Investment return', maintenance: 'Maintenance',
      failure: 'Failure provision', finishing: 'Finishing', labor: 'Labor',
      modeling: '3D modeling', overhead: 'Overhead (allocated)', consumables: 'Consumables',
      flush: 'Multicolor purge (ACE)',
      addons: 'Add-ons & finishing', add_consumable: 'Add consumable',
      packaging: 'Packaging', shipping: 'Shipping', per_order: 'per order',
      price_block: 'Selling price', margin: 'Markup', real_margin: 'Gross margin', card_fee: 'Card/marketplace fee',
      cost: 'Cost', total_cost: 'Total cost', suggested: 'Suggested price',
      unit_price: 'Unit price', profit: 'Profit', per_piece: 'per part', total_for: 'total for',
      breakdown: 'Cost breakdown', save_quote: 'Save quote', update_quote: 'Update quote', export_pdf: 'Export PDF',
      reset: 'Clear', material_cost: 'Material',
      add_printer: 'New printer', add_material: 'New material', edit: 'Edit', remove: 'Remove',
      duplicate: 'Duplicate', save: 'Save', cancel: 'Cancel', confirm_del: 'Remove this item?',
      power: 'Power', machine_value: 'Machine value', lifespan: 'Lifespan (years)',
      payback: 'Pay off in (months)', hours_day: 'Hours/day', days_month: 'Days/month',
      maint_pct: 'Maintenance %', fail_pct: 'Failures %',
      model_label: 'Model', price_kg: 'Price per kg', density: 'Density', diameter: 'Diameter', mat_type: 'Type',
      spool: 'Spool weight',
      history_title: 'Quote history', history_empty: 'No saved quotes yet.',
      hist_open: 'Open', hist_load: 'Load into calculator',
      settings_title: 'Settings', language: 'Language', currency: 'Currency',
      energy_tariff: 'Energy tariff', labor_rate: 'Labor rate',
      monthly_overhead: 'Monthly fixed costs', overhead_hours: 'Productive hours/month',
      default_margin: 'Default markup', finishing_pct: 'Finishing % (of material)',
      finishing_hint: 'applied automatically in simple mode',
      sec_business: 'Business', sec_costs: 'Default costs', sec_pricing: 'Profit & pricing',
      sec_appearance: 'Appearance', main_color: 'Main color', custom_color: 'Custom color',
      theme: 'Theme', theme_console: 'Console', theme_blueprint: 'Blueprint', theme_paper: 'Paper', preview: 'Preview',
      pricing_hint: 'applied by default to every new quote',
      quote_for: 'Quote for', client: 'Client', date: 'Date', valid: 'Valid until',
      item: 'Item', qty: 'Qty', subtotal: 'Subtotal', generated: 'Generated with HΦSTO · the 3D pricing forge',
      no_printer: 'Add a printer first', no_material: 'Add a material first',
      empty_calc: 'Fill in the part data to see the price.',
      print_quote: 'Print / Save PDF', back: 'Back', notes: 'Notes',
      saved_ok: 'Quote saved!', updated_ok: 'Quote updated!', show_advanced: 'Show advanced costs',
      stock_warn: 'Insufficient stock', stock_need: 'needs', stock_have: 'left', sell_eq: 'Selling price',
      add_hint_mat: 'click the empty spool', add_sub_mat: 'load filament',
      add_hint_prn: 'free bay available', add_sub_prn: 'install machine', add_sub_job: 'drop on belt',
      farm_lanes: 'Machines', overbook: 'full', sched_hint: 'click a free cell to schedule on that printer/day',
      printing_cost: 'Printing cost', standby: 'Standby', layers_n: 'layers', cost_items: 'costs',
      brand: 'Brand', color_name: 'Color name', stock: 'Stock', spools_n: 'Spools',
      remaining: 'Remaining', low_stock: 'Low-stock alert', low_stock_tag: 'Low stock',
      sec_stock: 'Stock', refill: 'Refill spool', cost_per_spool: 'Spool cost',
      nfc_tag: 'NFC', nfc_gen: 'Generate NFC tag', nfc_title: 'Filament NFC tag', nfc_ext_temp: 'Extruder temp', nfc_bed_temp: 'Bed temp',
      nfc_length: 'Total length', nfc_write: 'Write to tag', nfc_dump: 'Memory dump', copy_hex: 'Copy hex', copied: 'Copied!',
      nfc_regen: 'Generate new SKU', nfc_ready: '{fmt} tag ready — write, download or copy', nfc_approach: 'Bring the NFC tag close...',
      nfc_written: 'Tag written successfully!', nfc_error: 'Write failed', nfc_unsupported: 'Web NFC unavailable in this browser (use Chrome on Android to write). You can still download .bin or copy the hex.',
      nfc_brand_hint: 'slicer always reads as Anycubic', nfc_note: 'Use NTAG213/215/216 tags · write 2 tags per spool (one on each side).',
      sec_nfc: 'NFC / Tags', nfc_format: 'Tag format', nfc_custom: 'custom format', nfc_payload: 'Payload',
      nfc_default_fmt: 'Default format', nfc_no_custom: 'No custom formats.', nfc_add_fmt: 'New format', nfc_import_fmt: 'Import format',
      nfc_fmt_name: 'Format name', nfc_template: 'Template', nfc_placeholders: 'Available variables (click to insert)',
      nfc_enabled: 'NFC enabled', nfc_view_example: 'View template example', nfc_example: 'Template example', nfc_imported: 'Format imported!', nfc_import_err: 'Invalid file',
      nav_schedule: 'Schedule', schedule_title: 'Print schedule', schedule_sub: 'track and schedule jobs',
      nav_dash: 'Dashboard', dash_title: 'Dashboard', dash_sub: 'your business at a glance',
      kpi_revenue: 'Confirmed (month)', kpi_pipeline: 'In pipeline', kpi_profit: 'Profit this month', kpi_quotes: 'Quotes this month',
      kpi_jobs: 'Scheduled prints', revenue_6m: 'Revenue (6 months)', stock_alerts: 'Stock alerts',
      recent_quotes: 'Recent quotes', top_parts: 'Most profitable parts', all_ok: 'Stock is healthy', new_quote: 'New quote',
      avg_margin: 'Average margin', total_all: 'All-time total', this_month: 'This month',
      add_job: 'Schedule print', job_title: 'Job', job_date: 'Date', status: 'Status',
      st_queued: 'Queued', st_printing: 'Printing', st_done: 'Done', st_failed: 'Failed',
      today: 'Today', upcoming: 'Upcoming', no_jobs: 'No prints scheduled.',
      est_hours: 'Estimated hours', from_quote: 'Quote', none: 'None',
      mark_done: 'Complete', deduct_stock: 'Deduct filament on completion',
      link_part: 'Part to print', link_manual: 'Standalone (no quote)', no_quotes_hint: 'save a quote in the calculator first',
      scheduled_tag: 'Scheduled', schedule_this: 'Schedule print', go_schedule: 'View in schedule',
      nav_catalog: 'Catalog', catalog_title: 'Product catalog', catalog_sub: 'parts ready to quote in 1 click',
      add_product: 'New product', save_to_catalog: 'Save to catalog', quote_product: 'Quote', product_saved: 'Product saved to catalog!',
      catalog_empty: 'No products in the catalog yet.', from_catalog: 'from catalog', product_name: 'Product name',
      nav_compare: 'Compare', compare_title: 'Setup comparison', compare_sub: 'same part in up to 3 setups',
      compare_inline: 'Compare printer / material', compare_hint: 'enter the part weight to compare', current_setup: 'Current',
      add_setup: 'Add setup', best: 'Best', cheapest: 'Cheapest', fastest: 'Fastest', setup_n: 'Setup',
      tiers_title: 'Price tiers', tier_retail: 'Retail', tier_wholesale: 'Wholesale', tier_reseller: 'Reseller',
      sec_tiers: 'Price tiers', sec_contact: 'Contact & Pix', sec_sound: 'Sound & effects',
      contact_name: 'Name / studio', contact_whats: 'WhatsApp (digits only)', sound_on: 'Anvil sound', forge_bar_s: 'Forge thermometer',
      present_mode: 'Presentation mode', exit_present: 'Exit', scan_quote: 'Point your camera', forge_temp: 'Forge temperature',
      restock_title: 'Restock list', restock_sub: 'filaments below minimum', buy_n: 'restock',
      replay: 'Replay print',
      cmd_placeholder: 'Search screens, materials, quotes...', cmd_empty: 'Nothing found', cmd_go: 'Go to', cmd_nav: 'navigate', cmd_open: 'open', cmd_jump: 'jump',
      nav_clients: 'Clients', crm: 'crm', add_client: 'New client', client_name: 'Name', client_contact: 'Contact',
      clients_empty: 'No clients yet.', total_billed: 'billed', no_client: 'No client',
      sec_backup: 'Backup & data', backup_export: 'Export backup', backup_import: 'Import backup',
      backup_replace: 'Replace all', backup_merge: 'Merge', backup_ok: 'Backup restored!', backup_err: 'Invalid file',
      backup_hint: 'download a .json with everything (materials, printers, history, clients, orders, settings)', danger_zone: 'Danger zone', wipe_all: 'Erase everything', wipe_confirm: 'Erase ALL data? This cannot be undone.',
      st_quote_draft: 'Draft', st_quote_sent: 'Sent', st_quote_approved: 'Approved', st_quote_rejected: 'Rejected', st_quote_expired: 'Expired', quote_status: 'Status',
      orders_title: 'Orders & Service Desk', orders_sub: 'customer intake to delivery',
      sales_channel: 'Sales channel', tax_regime: 'Tax / NF', per_plate: 'Parts per plate',
      urgency_opt: 'Rush order', coupon: 'Coupon', total_override: 'Override total price',
      fees_taxes: 'Fees & taxes', quote_thanks: 'THANK YOU!',
      more: 'More', reserved: 'reserved', available_stock: 'available',
      moonkobra_title: 'MoonKobra Integration', moonkobra_import: 'Import from MoonKobra',
      moonkobra_print: 'Print on MoonKobra',
      nav_finance: 'Finance', finance_title: 'Finance & P&L', finance_sub: 'receivables, expenses and real margin',
    },
  };

  function curInfo(settings) {
    const code = settings && settings.currency ? settings.currency : 'BRL';
    return CURRENCIES[code] || CURRENCIES.BRL;
  }

  function safeVal(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function money(value, settings) {
    const c = curInfo(settings);
    const v = safeVal(value);
    try {
      return new Intl.NumberFormat(c.locale, { style: 'currency', currency: c.code }).format(v);
    } catch {
      return c.symbol + ' ' + v.toFixed(2);
    }
  }

  function curSymbol(settings) {
    return curInfo(settings).symbol;
  }

  function num(value, settings, dec) {
    const c = curInfo(settings);
    const loc = c.locale || ((settings && settings.lang === 'en') ? 'en-US' : 'pt-BR');
    const d = dec == null ? 2 : dec;
    const v = safeVal(value);
    try {
      return new Intl.NumberFormat(loc, { minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
    } catch {
      return v.toFixed(d);
    }
  }

  function t(lang, key, params) {
    const raw = (STR[lang] && STR[lang][key]) || STR.pt[key] || key;
    if (!params) return raw;
    return String(raw).replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
  }

  return { STR, CURRENCIES, money, curSymbol, num, t };
})();
