# TLA Events — Auditoria de Segurança V4.8 (05-12-2026)

## Âmbito

Projeto Supabase `SignUp_Events` (organização **Free**) e portal GitHub `toplinkagency/portal`.

- **11 tabelas públicas:** RLS ativo em todas; não existem views públicas no inventário inspecionado.
- **Funções SECURITY DEFINER executáveis por `anon`: 0.** O acesso a `rls_auto_enable()` foi revogado na V4.8.
- **Funções SECURITY DEFINER executáveis por `authenticated`: 51.** O aviso do linter abrange o padrão de execução privilegiada, não identifica automaticamente uma falha de autorização.
- **Funções históricas endurecidas nesta atualização:** 10 RPCs, exigindo também `account_status='active'` e `must_change_password=false`.
- **Inscrições, pagamentos, vagas e lista de espera:** testados com transações revertidas, incluindo recusa para utilizador sem papel administrativo, categoria e pagamento não herdado e ausência de inscrições canceladas nas listas ativas.

## Alertas que permanecem

1. **Leaked Password Protection Disabled:** não é configurável nesta organização Free; a funcionalidade Supabase requer o plano Pro ou superior. Ativar em Supabase Auth quando o plano o permitir. Não alterar via SQL (não é uma configuração da base de dados).
2. **Authenticated SECURITY DEFINER callable:** 51 funções. O frontend usa RPCs autorizadas por `authenticated`, que exigem acesso administrativo real. Revogar indiscriminadamente todas estas funções bloquearia a administração. A mitigação aplicada foi reforçar verificações de identidade, permissões e estado das contas.

## Inventário das funções privilegiadas

O inventário abaixo classifica a verificação de autorização visível no **código da função**. Classificação estática, não equivale a prova de segurança contra todas as ameaças.

| Função | Via de controlo |
|---|---|
| `tla_admin_free_reserved_slots(p_event_id uuid)` | Papel/conta administrativa (direta) |
| `tla_admin_get_rounds(p_event_id uuid)` | Papel/conta administrativa (direta) |
| `tla_admin_list_accounts()` | Papel/conta administrativa (direta) |
| `tla_admin_list_events()` | Papel/conta administrativa (direta) |
| `tla_admin_list_registrations(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_admin_login_state()` | Papel/conta administrativa (direta) |
| `tla_admin_login_state_v2()` | Papel/conta administrativa (direta) |
| `tla_admin_operate(p_event_id uuid, p_operation text, p_slot_id uuid)` | Papel/conta administrativa (direta) |
| `tla_admin_set_round_status(p_round_id uuid, p_new_status text)` | Papel/conta administrativa (direta) |
| `tla_archive_event(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_change_event_status(p_event_id uuid, p_new_status text)` | Permissão por evento (direta) |
| `tla_configure_rounds(p_event_id uuid, p_rounds jsonb)` | Permissão por evento (direta) |
| `tla_create_event(p_name text, p_slug text, p_event_date date, p_timezone_name text, p_description text, p_host_name text, p_host_poppo_id text, p_prize_description text, p_sponsors text, p_rules text, p_whatsapp_url text)` | Papel/conta administrativa (direta) |
| `tla_release_slot_to_public(p_slot_id uuid)` | Permissão por evento (direta) |
| `tla_review_registration(p_registration_id uuid, p_decision text, p_reason text)` | Permissão por evento (direta) |
| `tla_set_category_access_batch(p_event_id uuid, p_category text, p_is_open boolean, p_round_ids uuid[])` | Permissão por evento (direta) |
| `tla_set_round_category_access(p_round_id uuid, p_category text, p_is_open boolean)` | Permissão por evento (direta) |
| `tla_superadmin_set_organizer_active(p_target_user_id uuid, p_is_active boolean, p_reason text)` | Papel/conta administrativa (direta) |
| `tla_unarchive_event(p_event_id uuid)` | Papel/conta administrativa (direta) |
| `tla_v42_bulk_category(p_event_id uuid, p_category text, p_is_open boolean)` | Permissão por evento (direta) |
| `tla_v42_bulk_group_status(p_event_id uuid, p_open boolean)` | Permissão por evento (direta) |
| `tla_v42_delete_draft_event(p_event_id uuid, p_confirm_slug text)` | Papel/conta administrativa (direta) |
| `tla_v42_set_admin_status(p_target_user_id uuid, p_next_status text, p_reason text)` | Papel/conta administrativa (direta) |
| `tla_v44_pending_summary()` | Papel/conta administrativa (direta) |
| `tla_v44_update_own_name(p_display_name text)` | Papel/conta administrativa (direta) |
| `tla_v45_create_event(p_name text, p_slug text, p_event_date date, p_timezone_name text, p_description text, p_host_name text, p_host_poppo_id text, p_prize_description text, p_sponsors text, p_rules text, p_whatsapp_url text, p_registration_fee_coins integer)` | Delegação para função protegida |
| `tla_v45_management_summary(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v45_release_group(p_event_id uuid, p_round_id uuid)` | Permissão por evento (direta) |
| `tla_v45_release_group_summary(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v45_set_registration_fee(p_event_id uuid, p_fee_coins integer)` | Permissão por evento (direta) |
| `tla_v45_update_event(p_event_id uuid, p_name text, p_description text, p_host_name text, p_host_poppo_id text, p_prize_description text, p_sponsors text, p_rules text, p_whatsapp_url text, p_registration_fee_coins integer)` | Delegação para função protegida |
| `tla_v471_admin_available_slots(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v471_admin_promote_waitlist(p_waitlist_id uuid, p_round_id uuid, p_category text, p_reason text)` | Permissão por evento (direta) |
| `tla_v471_admin_remove_registration(p_registration_id uuid, p_reason text)` | Permissão por evento (direta) |
| `tla_v471_admin_replace_registration(p_registration_id uuid, p_name text, p_poppo_id text, p_reason text)` | Permissão por evento (direta) |
| `tla_v471_list_waitlist(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v47_list_waitlist(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v47_remove_waitlist(p_waitlist_id uuid, p_reason text)` | Permissão por evento (direta) |
| `tla_v47_set_waitlist_enabled(p_event_id uuid, p_enabled boolean)` | Permissão por evento (direta) |
| `tla_v47_update_payment(p_registration_id uuid, p_status text)` | Permissão por evento (direta) |
| `tla_v47_waitlist_settings(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v481_admin_remove_registration(p_registration_id uuid)` | Delegação para função protegida |
| `tla_v481_admin_replace_registration(p_registration_id uuid, p_name text, p_poppo_id text, p_category text)` | Permissão por evento (direta) |
| `tla_v481_release_all_groups(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v481_update_event_details(p_event_id uuid, p_event_date date, p_name text, p_description text, p_host_name text, p_host_poppo_id text, p_prize_description text, p_sponsors text, p_rules text, p_whatsapp_url text, p_registration_fee_coins integer)` | Permissão por evento (direta) |
| `tla_v4_get_event_settings(p_event_id uuid)` | Permissão por evento (direta) |
| `tla_v4_list_audit_logs(p_event_id uuid, p_limit integer)` | Permissão por evento (direta) |
| `tla_v4_list_organizers(p_event_id uuid)` | Papel/conta administrativa (direta) |
| `tla_v4_set_organizer_access(p_event_id uuid, p_user_id uuid, p_can_manage boolean)` | Papel/conta administrativa (direta) |
| `tla_v4_set_registration_enabled(p_event_id uuid, p_enabled boolean)` | Permissão por evento (direta) |
| `tla_v4_update_event(p_event_id uuid, p_name text, p_description text, p_host_name text, p_host_poppo_id text, p_prize_description text, p_sponsors text, p_rules text, p_whatsapp_url text)` | Permissão por evento (direta) |

## Resultados da revisão de segurança

- Papel/conta administrativa (direta): **17** função(ões)
- Permissão por evento (direta): **31** função(ões)
- Delegação para função protegida: **3** função(ões)

### Princípios obrigatórios

- Cada operação de edição tem de validar Super Administrador ou organizador autorizado ao **evento específico**, e nunca apenas a existência de JWT.
- Contas bloqueadas, suspensas ou ainda a definir a primeira palavra-passe não podem gerir eventos.
- A categoria efetiva de uma inscrição corresponde à categoria da vaga física na base de dados.
- Substituições e transferências usam bloqueios transacionais/índices únicos para impedir sobrelotação.
- Uma inscrição `cancelled` mantém-se na auditoria, mas não ocupa vaga nem aparece nas listagens ativas.
- A API pública mantém Turnstile, limites de tentativas e chave de serviço apenas no servidor.

### Limitações e próximos controlos

Os contratos e testes de integração comprovam os cenários implementados. A revisão não substitui testes dinâmicos no navegador e testes de carga concorrente reais. O aviso do linter para RPCs `authenticated` permanecerá enquanto o frontend aceder diretamente a funções privilegiadas no esquema exposto. Uma eventual migração para API privada exigirá redesenhar as chamadas e a autorização, não uma simples revogação em massa.

Fontes: https://supabase.com/docs/guides/auth/password-security e https://supabase.com/docs/guides/database/database-linter.
