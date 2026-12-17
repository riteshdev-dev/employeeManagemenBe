export interface PaginationQuery {
  page?: string | number;
  limit?: string | number;
  [key: string]: unknown;
}

export const getPagination = (query: PaginationQuery) => {
  const page = parseInt(String(query.page), 10) || 1;
  const limit = Math.min(parseInt(String(query.limit), 10) || 10, 100);
  const offset = (page - 1) * limit;
  return { page, limit, offset };
};

export const buildPaginationMeta = (total: number, page: number, limit: number) => ({
  total,
  page,
  limit,
  totalPages: Math.ceil(total / limit)
});
