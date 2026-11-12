// The public cluster name decides which affordances a build offers: the burner wallet, the faucet
// and explorer links. Next inlines NEXT_PUBLIC_* at build time, so a typo or a custom deployment
// that never named its cluster would otherwise render as devnet (SECURITY.md A3-7). This module is
// pure, so the build guard in next.config.ts and the browser bundle share one parser.
export type Cluster = 'devnet' | 'localnet' | 'mainnet';

const CLUSTERS: readonly Cluster[] = ['devnet', 'localnet', 'mainnet'];

export function parseCluster(value: string | undefined): Cluster | undefined {
  const cluster = value?.trim();
  return CLUSTERS.find((candidate) => candidate === cluster);
}

/** Public values that make a build a deployment, rather than the public devnet defaults. */
const DEPLOYMENT_ENV = [
  'NEXT_PUBLIC_SOLANA_RPC_URL',
  'NEXT_PUBLIC_KISS_PROGRAM_ID',
  'NEXT_PUBLIC_USDC_MINT',
] as const;

/**
 * The cluster, refusing values that would fall back to devnet by accident.
 *
 * A custom deployment must name its cluster: otherwise a mainnet build that set a program, mint or
 * RPC but forgot NEXT_PUBLIC_SOLANA_CLUSTER would label itself devnet and offer the burner wallet.
 * A build with none of those overrides is the public devnet deployment, so it may omit the name.
 */
export function checkedCluster(env: Record<string, string | undefined>): Cluster {
  const raw = env.NEXT_PUBLIC_SOLANA_CLUSTER?.trim();
  const cluster = parseCluster(raw);
  if (raw && !cluster) {
    throw new Error(
      `NEXT_PUBLIC_SOLANA_CLUSTER must be devnet, localnet or mainnet; got ${JSON.stringify(raw)}`,
    );
  }
  if (!cluster && DEPLOYMENT_ENV.some((name) => env[name]?.trim())) {
    throw new Error(
      'NEXT_PUBLIC_SOLANA_CLUSTER must name the cluster when NEXT_PUBLIC_SOLANA_RPC_URL, ' +
        'NEXT_PUBLIC_KISS_PROGRAM_ID or NEXT_PUBLIC_USDC_MINT is set (SECURITY.md A3-7)',
    );
  }
  return cluster ?? 'devnet';
}
