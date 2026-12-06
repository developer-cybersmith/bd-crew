/**
 * ERC-8004 agent identity (Celo mainnet, chain id 42220).
 *
 * Flow: build the registration file -> store it as a data: URI -> call the
 * registry's `register` from the agent wallet (tagged) -> read the agent id from
 * the `Registered` event.
 *
 * GOLDEN RULE: registration happens BEFORE any transaction meant to count, and
 * `registerAgent` is the only write here — it is tagged via `sendTagged`.
 */
import { encodeFunctionData, parseEventLogs, type Hex } from 'viem';
import { IDENTITY_REGISTRY, type Network } from '../lib/network.ts';
import { publicClient, sendTagged, accountFromEnv } from '../lib/wallet.ts';

export const identityAbi = [
  {
    type: 'function',
    name: 'register',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'agentURI', type: 'string' }],
    outputs: [{ name: 'agentId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'ownerOf',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'function',
    name: 'tokenURI',
    stateMutability: 'view',
    inputs: [{ name: 'tokenId', type: 'uint256' }],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'agentWallet',
    stateMutability: 'view',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
  {
    type: 'event',
    name: 'Registered',
    inputs: [
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'agentURI', type: 'string' },
      { name: 'owner', type: 'address', indexed: true },
    ],
  },
] as const;

export interface RegistrationFile {
  name: string;
  description: string;
  version?: string;
  type?: string;
  /** Endpoints the agent offers or consumes, e.g. our paid x402 cohort endpoint. */
  services?: Array<{ name: string; endpoint: string; description?: string }>;
  /** Public agent wallet address. Never a key. */
  wallet?: `0x${string}`;
}

/** Encode a registration file as a `data:` URI, the way the registry expects. */
export function registrationFileToDataUri(file: RegistrationFile): string {
  const json = JSON.stringify(file);
  const base64 = Buffer.from(json, 'utf8').toString('base64');
  return `data:application/json;base64,${base64}`;
}

export interface RegisteredAgent {
  agentId: bigint;
  hash: Hex;
  owner: `0x${string}`;
  agentURI: string;
}

/** Register an agent identity. This is a tagged on-chain write. */
export async function registerAgent(net: Network, file: RegistrationFile): Promise<RegisteredAgent> {
  const account = accountFromEnv();
  const accountWithWallet: RegistrationFile = { ...file, wallet: file.wallet ?? account.address };
  const agentURI = registrationFileToDataUri(accountWithWallet);
  const registry = IDENTITY_REGISTRY[net.name];

  const data = encodeFunctionData({ abi: identityAbi, functionName: 'register', args: [agentURI] });
  const hash = await sendTagged(net, { to: registry, data });
  const receipt = await publicClient(net).waitForTransactionReceipt({ hash });
  const [registered] = parseEventLogs({ abi: identityAbi, eventName: 'Registered', logs: receipt.logs });
  if (!registered) {
    throw new Error(`registration tx ${hash} mined but no Registered event was found`);
  }
  return {
    agentId: registered.args.agentId as bigint,
    hash,
    owner: account.address,
    agentURI,
  };
}

export interface AgentIdentity {
  agentId: string;
  owner: string;
  agentURI: string;
  agentWallet: string | null;
}

/** Read an agent's identity back from the registry. */
export async function readAgent(net: Network, agentId: bigint): Promise<AgentIdentity> {
  const client = publicClient(net);
  const registry = IDENTITY_REGISTRY[net.name];
  const [owner, agentURI] = await Promise.all([
    client.readContract({ address: registry, abi: identityAbi, functionName: 'ownerOf', args: [agentId] }) as Promise<string>,
    client.readContract({ address: registry, abi: identityAbi, functionName: 'tokenURI', args: [agentId] }) as Promise<string>,
  ]);
  let agentWallet: string | null = null;
  try {
    agentWallet = (await client.readContract({
      address: registry,
      abi: identityAbi,
      functionName: 'agentWallet',
      args: [agentId],
    })) as string;
  } catch {
    agentWallet = null;
  }
  return { agentId: agentId.toString(), owner, agentURI, agentWallet };
}

/** The JSON payload inside a registration `data:` URI, for the evidence table. */
export function decodeDataUri(uri: string): RegistrationFile | null {
  const match = /^data:application\/json;base64,(.*)$/.exec(uri);
  if (!match?.[1]) return null;
  try {
    return JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')) as RegistrationFile;
  } catch {
    return null;
  }
}
