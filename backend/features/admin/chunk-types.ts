export type ChunkResponse = {
  _id: string;
  id: string;
  pageContent: string;
  metadata: {
    tagIds: string[];
    source: string;
  };
  createdAt: string;
  updatedAt: string;
};

export type ChunkCreateInput = {
  pageContent: string;
  metadata?: {
    tagIds?: string[];
    source?: string;
  };
};

export type ChunkUpdateInput = {
  pageContent?: string;
  metadata?: {
    tagIds?: string[];
    source?: string;
  };
};

export type ChunkListResponse = {
  chunks: ChunkResponse[];
  total: number;
};

export type ChunkSearchMode = 'text' | 'semantic';

export type ChunkFilter = {
  tagId?: string;
  source?: string;
  search?: string;
  searchMode?: ChunkSearchMode;
};
