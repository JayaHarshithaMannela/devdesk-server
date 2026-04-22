import { Snapshot } from '../types/snapshot';
import { getLatestSnapshot, saveSnapshot } from '../data/store';

export const createSnapshot = async (snapshot: Snapshot): Promise<Snapshot> => {
  return await saveSnapshot(snapshot);
};

export const getSnapshotForProject = async (projectId: string): Promise<Snapshot | undefined> => {
  return await getLatestSnapshot(projectId);
};
