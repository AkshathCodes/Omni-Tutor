// Omni Tutor build shim for the subset used by the vendored DevKit.
declare module "proper-lockfile" {
  export default {
    lock(file: string, options: {
      stale?: number;
      lockfilePath?: string;
      update?: number;
      retries?: number;
      realpath?: boolean;
      onCompromised?: (error: Error) => void;
    }): Promise<() => Promise<void>>;
  };
}
