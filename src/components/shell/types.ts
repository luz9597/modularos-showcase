/** Data the workspace shell needs. Loaded on the server and passed down as props. */
export interface ShellWorkspace {
  id: string;
  slug: string;
  name: string;
  industry: string;
  /** Tenant brand colour as a hex string, for example "#1f6f5c". */
  brandColor: string;
  /** Capability keys enabled for this workspace, for example "messaging" or "gallery". */
  capabilities: string[];
}

export interface ShellData {
  current: ShellWorkspace;
  workspaces: ShellWorkspace[];
}
