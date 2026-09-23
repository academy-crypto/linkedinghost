-- Criação da tabela de pedidos de suporte/demonstração
-- Migration ID: 20260922000000

CREATE TABLE IF NOT EXISTS support_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('demo', 'suporte')),
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'archived')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Indexes para pesquisas
CREATE INDEX IF NOT EXISTS support_requests_user_id_idx ON support_requests(user_id);
CREATE INDEX IF NOT EXISTS support_requests_email_idx ON support_requests(email);
CREATE INDEX IF NOT EXISTS support_requests_created_at_idx ON support_requests(created_at);

-- Row Level Security
ALTER TABLE support_requests ENABLE ROW LEVEL SECURITY;

-- Utilizadores só podem ver os próprios pedidos
CREATE POLICY "users_can_view_own_requests" ON support_requests
  FOR SELECT USING (auth.uid() = user_id);

-- Utilizadores só podem criar pedidos para si próprios
CREATE POLICY "users_can_insert_own_requests" ON support_requests
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Apenas administradores podem ver todos (para a equipa de suporte)
-- Nota: esta policy aplica-se a admin_users customizada ou super-admins
-- Em produção: substituir por uma verificação de RLS baseada em tabelas de admins
-- CREATE POLICY "admin_can_view_all_requests" ON support_requests
--   FOR SELECT USING (
--     EXISTS (
--       SELECT 1 FROM platform_admins
--       WHERE platform_admins.user_id = auth.uid()
--     )
--   );

-- Comentários
COMMENT ON TABLE support_requests IS 'Pedidos de demonstração e suporte dos utilizadores.';
COMMENT ON COLUMN support_requests.type IS 'Tipo de pedido: demonstração ou suporte técnico.';
COMMENT ON COLUMN support_requests.status IS 'Estado: pendente, enviado (email disparado), ou arquivado.';
