declare module "*deploy-checklist.mjs" {
  export interface DeployChecklistError {
    file: string;
    table?: string;
    column?: string;
    varName?: string;
    function?: string;
    message: string;
  }

  export function extractSchemaFromMigrations(migrationsDir?: string): Record<string, Set<string>>;
  export function checkEdgeFunctionColumns(functionsDir?: string, schema?: Record<string, Set<string>> | null): DeployChecklistError[];
  export function checkFrontendEnvVars(desktopSrcDir?: string, envExamplePath?: string): DeployChecklistError[];
  export function checkRedirectUri(frontConnectPath?: string, callbackFunctionPath?: string): DeployChecklistError[];
  export function checkVerifyJwtConfig(configTomlPath?: string, functionsDir?: string): DeployChecklistError[];
  export function runDeployChecklist(): boolean;
}
