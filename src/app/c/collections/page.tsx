/**
 * 合集管理页面
 * 路由: /c/collections
 */

'use client';

import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import Image from 'next/image';
import { Button, Input, Tag, Switch, Card, Space } from 'antd';
import { message, modal } from "@/components/AntdAppFeedbackBridge";
import type { TableColumnsType } from 'antd';
import {
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  HistoryOutlined,
  SearchOutlined,
  UnorderedListOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  SaveOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons';
import axios from 'axios';
import dayjs from 'dayjs';
import { useAuth } from '@/contexts/AuthContext';
import {
  COLLECTION_CREATE,
  COLLECTION_DELETE,
  COLLECTION_EDIT,
  COLLECTION_VIEW,
} from '@/constants/permissions';
import type { SerializedCollection } from '@/dto/collection.dto';
import EntityChangeHistoryModal from '@/components/EntityChangeHistoryModal';
import { EntityType } from '@/types/entity-change';
import { optimizeImageUrl, ImageOptimizationType } from '@/lib/image';
import ResponsiveTable from '@/components/ResponsiveTable';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  AdminActionButton,
  AdminPageHeader,
  AdminTableActions,
} from '@/components/admin/AdminPageHeader';
import {
  getCollectionVisualCompleteness,
  resolveCollectionVisual,
} from '@/lib/collection-visual';
import { useStyleVariant } from '@/lib/site-style/useStyleVariant';

const { Search } = Input;
const confirm = (...args: Parameters<typeof modal.confirm>) => modal.confirm(...args);

/**
 * 从 URL 查询参数中读取状态
 */
function useUrlState() {
  const searchParams = useSearchParams();

  return useMemo(() => ({
    searchText: searchParams.get('q') || '',
    current: parseInt(searchParams.get('page') || '1', 10),
    pageSize: parseInt(searchParams.get('pageSize') || '20', 10),
  }), [searchParams]);
}

/**
 * 查询参数类型定义
 */
interface QueryParams {
  q?: string;
  page?: number;
  pageSize?: number;
}

/**
 * 更新 URL 查询参数
 */
function useUpdateUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return useCallback((updates: Partial<QueryParams>) => {
    const currentParams: QueryParams = {
      q: searchParams.get('q') || undefined,
      page: searchParams.get('page') ? parseInt(searchParams.get('page')!, 10) : undefined,
      pageSize: searchParams.get('pageSize') ? parseInt(searchParams.get('pageSize')!, 10) : undefined,
    };

    const mergedParams: QueryParams = {
      ...currentParams,
      ...updates,
    };

    const params = new URLSearchParams();

    if (mergedParams.q && mergedParams.q.trim()) {
      params.set('q', mergedParams.q.trim());
    }

    if (mergedParams.page && mergedParams.page > 1) {
      params.set('page', mergedParams.page.toString());
    }

    if (mergedParams.pageSize && mergedParams.pageSize !== 20) {
      params.set('pageSize', mergedParams.pageSize.toString());
    }

    const newUrl = params.toString() ? `?${params.toString()}` : '';
    router.replace(`${pathname}${newUrl}`, { scroll: false });
  }, [router, pathname, searchParams]);
}

function CollectionsManagePageContent() {
  const { user, hasPermission } = useAuth();
  const styleVariant = useStyleVariant();
  const canCreate = hasPermission(COLLECTION_CREATE);
  const canEdit = hasPermission(COLLECTION_EDIT);
  const canDelete = hasPermission(COLLECTION_DELETE);
  const router = useRouter();
  const { isMobile } = useBreakpoint();
  const urlState = useUrlState();
  const updateUrl = useUpdateUrl();

  const [collections, setCollections] = useState<SerializedCollection[]>([]);
  const [loading, setLoading] = useState(false);
  const [pendingStatusIds, setPendingStatusIds] = useState<Set<number>>(() => new Set());
  const [total, setTotal] = useState(0);
  const [searchInputValue, setSearchInputValue] = useState(urlState.searchText);
  // 变更历史弹窗状态
  const [changeHistoryModal, setChangeHistoryModal] = useState<{
    visible: boolean;
    collectionId: number | null;
    collectionName: string | null;
  }>({
    visible: false,
    collectionId: null,
    collectionName: null,
  });

  // 合集全局排序模式：上下移动 + 保存，复用合集内文章排序的模式
  const [sortMode, setSortMode] = useState(false);
  const [sortList, setSortList] = useState<SerializedCollection[]>([]);
  const [sortDirty, setSortDirty] = useState(false);
  const [savingSort, setSavingSort] = useState(false);
  const [loadingSortList, setLoadingSortList] = useState(false);

  // 使用 useMemo 避免每次渲染都创建新对象
  const pagination = useMemo(() => ({
    current: urlState.current,
    pageSize: urlState.pageSize,
    total: total,
  }), [urlState, total]);

  // 权限检查
  useEffect(() => {
    if (user && !hasPermission(COLLECTION_VIEW)) {
      message.error('无权限访问合集管理');
      router.push('/c/post');
    }
  }, [user, hasPermission, router]);

  /**
   * 当 URL 中的搜索关键词变化时，同步搜索框的值
   */
  useEffect(() => {
    setSearchInputValue(urlState.searchText);
  }, [urlState.searchText]);

  // 加载合集列表
  const loadCollections = useCallback(async (pageNum?: number, pageSize?: number) => {
    if (!user) {
      message.warning('请先登录');
      return;
    }

    setLoading(true);
    try {
      const currentPage = pageNum ?? urlState.current;
      const currentPageSize = pageSize ?? urlState.pageSize;

      const params: Record<string, string | number> = {
        pageNum: currentPage,
        pageSize: currentPageSize,
        status: 'all', // 获取所有状态的合集，包括隐藏的
      };

      if (urlState.searchText) {
        params.query = urlState.searchText;
      }

      const res = await axios.get('/api/collections/manage', {
        params,
        headers: { 'Cache-Control': 'no-cache' },
      });

      if (res.data.status) {
        setCollections(res.data.data.record);
        setTotal(res.data.data.total);
      } else {
        message.error('获取合集列表失败');
      }
    } catch (error) {
      console.error('获取合集列表失败:', error);
      message.error('获取合集列表失败');
    } finally {
      setLoading(false);
    }
  }, [user, urlState]);

  /**
   * 统一的查询参数更新方法
   */
  const updateQueryParams = useCallback((updates: Partial<QueryParams>) => {
    updateUrl(updates);
  }, [updateUrl]);

  /**
   * 当 URL 状态变化时，重新加载数据
   */
  useEffect(() => {
    if (user) {
      loadCollections(urlState.current, urlState.pageSize);
    }
  }, [user, loadCollections, urlState]);

  // 删除合集
  const handleDelete = async (id: number, title: string) => {
    if (!canDelete) return;
    confirm({
      title: '确认删除',
      content: `确定要删除合集「${title}」吗？此操作不可恢复。`,
      okText: '确定',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await axios.delete(`/api/collection/${id}`);

          if (res.data.status) {
            message.success('删除成功');
            loadCollections(urlState.current, urlState.pageSize);
          } else {
            message.error(res.data.message || '删除失败');
          }
        } catch (error) {
          console.error('删除合集失败:', error);
          message.error('删除合集失败');
        }
      },
    });
  };

  // 查看变更历史
  const handleViewChangeHistory = (collection: SerializedCollection) => {
    setChangeHistoryModal({
      visible: true,
      collectionId: collection.id,
      collectionName: collection.title || `合集 #${collection.id}`,
    });
  };

  // 进入合集全局排序模式：一次性加载全部合集（合集数量很少，pageSize 100 足够）
  const enterSortMode = async () => {
    if (!user) {
      message.warning('请先登录');
      return;
    }
    setLoadingSortList(true);
    try {
      const res = await axios.get('/api/collections/manage', {
        params: { pageNum: 1, pageSize: 100, status: 'all' },
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (res.data.status) {
        setSortList(res.data.data.record);
        setSortDirty(false);
        setSortMode(true);
      } else {
        message.error('获取合集列表失败');
      }
    } catch (error) {
      console.error('获取合集列表失败:', error);
      message.error('获取合集列表失败');
    } finally {
      setLoadingSortList(false);
    }
  };

  // 排序模式内上下移动
  const handleSortMove = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sortList.length) return;
    setSortList((current) => {
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
    setSortDirty(true);
  };

  // 保存合集全局排序：序号越大越靠前，与合集内文章排序同款
  const handleSaveSort = async () => {
    setSavingSort(true);
    try {
      const res = await axios.put('/api/collections/sort', {
        orders: sortList.map((collection, index) => ({
          collection_id: collection.id,
          sort_order: sortList.length - index,
        })),
      });
      if (!res.data.status) {
        throw new Error(res.data.message || '保存排序失败');
      }
      message.success('合集排序已保存');
      setSortDirty(false);
      setSortMode(false);
      loadCollections(urlState.current, urlState.pageSize);
    } catch (error) {
      console.error('保存合集排序失败:', error);
      message.error(error instanceof Error ? error.message : '保存合集排序失败');
    } finally {
      setSavingSort(false);
    }
  };

  // 切换状态
  const handleToggleStatus = async (id: number, checked: boolean) => {
    if (!canEdit || pendingStatusIds.has(id)) return;

    const collection = collections.find((item) => item.id === id);
    if (!collection) return;
    const previousStatus = collection.status;

    setPendingStatusIds((current) => new Set(current).add(id));
    setCollections((current) => current.map((item) => (
      item.id === id ? { ...item, status: checked ? 1 : 0 } : item
    )));

    try {
      const res = await axios.put(`/api/collection/${id}`, {
        status: checked ? '1' : '0', // API schema 接收字符串状态
      });

      if (res.data.status) {
        message.success('状态更新成功');
      } else {
        throw new Error(res.data.message || '状态更新失败');
      }
    } catch (error) {
      console.error('更新状态失败:', error);
      setCollections((current) => current.map((item) => (
        item.id === id ? { ...item, status: previousStatus } : item
      )));
      const errorMessage = axios.isAxiosError(error)
        ? error.response?.data?.message || '更新状态失败，已恢复原状态'
        : error instanceof Error
          ? error.message
          : '更新状态失败，已恢复原状态';
      message.error(errorMessage);
    } finally {
      setPendingStatusIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  /**
   * 渲染单个合集的移动端卡片
   */
  const renderMobileCard = (record: SerializedCollection) => (
    <Card key={record.id} size="small" className="mb-3">
      <div className="flex gap-3">
        {/* 左侧缩略图 */}
        {resolveCollectionVisual(record, styleVariant).coverImageUrl && (
          <div className="shrink-0">
            <Image
              src={optimizeImageUrl(
                resolveCollectionVisual(record, styleVariant).coverImageUrl || '',
                ImageOptimizationType.SMALL_THUMBNAIL,
              )}
              alt={`${record.title}封面`}
              width={40}
              height={64}
              unoptimized={true}
              className="h-16 w-10 rounded object-cover"
              sizes="40px"
            />
          </div>
        )}
        {/* 右侧信息 */}
        <div className="flex-1 min-w-0">
          {/* 标题行：标题 + 状态开关 */}
          <div className="flex items-center justify-between gap-2">
            <a
              href={`/collections/${record.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline font-medium truncate"
            >
              {record.title}
            </a>
            <Switch
              checked={record.status === 1}
              onChange={(checked) => handleToggleStatus(record.id, checked)}
              disabled={!canEdit || pendingStatusIds.has(record.id)}
              loading={pendingStatusIds.has(record.id)}
              checkedChildren="显示"
              unCheckedChildren="隐藏"
              size="small"
            />
          </div>
          {/* 信息行：文章数 + 创建日期 */}
          <div className="mt-1 flex items-center gap-2 text-sm text-gray-500">
            <Tag color="blue">{record.article_count} 篇</Tag>
            <Tag color="gold">
              日 {getCollectionVisualCompleteness(record, 'day').configured}/{getCollectionVisualCompleteness(record, 'day').total}
            </Tag>
            <Tag color="cyan">
              夜 {getCollectionVisualCompleteness(record, 'night').configured}/{getCollectionVisualCompleteness(record, 'night').total}
            </Tag>
            <span>{dayjs(record.created_at).format('YYYY-MM-DD')}</span>
          </div>
          {/* 操作行 */}
          <AdminTableActions className="mt-2">
            {canEdit ? (
              <AdminActionButton
                icon={<UnorderedListOutlined />}
                onClick={() => router.push(`/c/collections/${record.id}/posts`)}
              >
                管理文章
              </AdminActionButton>
            ) : null}
            {canEdit ? (
              <AdminActionButton
                icon={<EditOutlined />}
                onClick={() => router.push(`/c/collections/${record.id}`)}
              >
                编辑
              </AdminActionButton>
            ) : null}
            <AdminActionButton
              icon={<HistoryOutlined />}
              onClick={() => handleViewChangeHistory(record)}
            >
              变更历史
            </AdminActionButton>
            {canDelete ? (
              <AdminActionButton
                color="danger"
                icon={<DeleteOutlined />}
                onClick={() => handleDelete(record.id, record.title)}
              >
                删除
              </AdminActionButton>
            ) : null}
          </AdminTableActions>
        </div>
      </div>
    </Card>
  );

  // 表格列定义
  const columns: TableColumnsType<SerializedCollection> = [
    {
      title: 'ID',
      dataIndex: 'id',
      key: 'id',
      width: 80,
    },
    {
      title: '封面',
      dataIndex: 'extends_json',
      key: 'cover',
      width: 100,
      render: (_, record) => {
        const src = resolveCollectionVisual(record, styleVariant).coverImageUrl;

        return src ? (
          <Image
            src={optimizeImageUrl(src, ImageOptimizationType.SMALL_THUMBNAIL)}
            alt={`${record.title}封面`}
            width={40}
            height={64}
            unoptimized={true}
            className="h-16 w-10 rounded object-cover"
            sizes="40px"
          />
        ) : (
          <div className="flex h-16 w-10 items-center justify-center rounded bg-slate-100 text-[10px] text-slate-400">
            未配置
          </div>
        );
      },
    },
    {
      title: '视觉资源',
      key: 'visuals',
      width: 150,
      render: (_, record) => {
        const day = getCollectionVisualCompleteness(record, 'day');
        const night = getCollectionVisualCompleteness(record, 'night');

        return (
          <Space orientation="vertical" size={2}>
            <Tag color={day.configured === day.total ? 'success' : 'gold'}>日间 {day.configured}/{day.total}</Tag>
            <Tag color={night.configured === night.total ? 'success' : 'cyan'}>夜间 {night.configured}/{night.total}</Tag>
          </Space>
        );
      },
    },
    {
      title: '标题',
      dataIndex: 'title',
      key: 'title',
      ellipsis: true,
      render: (title: string, record) => (
        <a
          href={`/collections/${record.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 hover:underline"
        >
          {title}
        </a>
      ),
    },
    {
      title: 'Slug',
      dataIndex: 'slug',
      key: 'slug',
      width: 150,
      ellipsis: true,
    },
    {
      title: '文章数',
      dataIndex: 'article_count',
      key: 'article_count',
      width: 100,
      render: (count: number) => <Tag color="blue">{count}</Tag>,
    },
    {
      title: '排序',
      dataIndex: 'sort_order',
      key: 'sort_order',
      width: 80,
      render: (sortOrder: number) => <Tag color="purple">{sortOrder ?? 0}</Tag>,
    },
    {
      title: '浏览量',
      dataIndex: 'total_views',
      key: 'total_views',
      width: 100,
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      width: 100,
      render: (status: number, record) => (
        <Switch
          checked={status === 1}
          onChange={(checked) => handleToggleStatus(record.id, checked)}
          disabled={!canEdit || pendingStatusIds.has(record.id)}
          loading={pendingStatusIds.has(record.id)}
          checkedChildren="显示"
          unCheckedChildren="隐藏"
        />
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 180,
      render: (date: string) => dayjs(date).format('YYYY-MM-DD HH:mm'),
    },
    {
      title: '操作',
      key: 'action',
      width: 240,
      render: (_, record) => (
        <AdminTableActions>
          {canEdit ? (
            <AdminActionButton
              icon={<UnorderedListOutlined />}
              onClick={() => router.push(`/c/collections/${record.id}/posts`)}
            >
              管理文章
            </AdminActionButton>
          ) : null}
          {canEdit ? (
            <AdminActionButton
              icon={<EditOutlined />}
              onClick={() => router.push(`/c/collections/${record.id}`)}
            >
              编辑
            </AdminActionButton>
          ) : null}
          <AdminActionButton
            icon={<HistoryOutlined />}
            onClick={() => handleViewChangeHistory(record)}
          >
            变更历史
          </AdminActionButton>
          {canDelete ? (
            <AdminActionButton
              color="danger"
              icon={<DeleteOutlined />}
              onClick={() => handleDelete(record.id, record.title)}
            >
              删除
            </AdminActionButton>
          ) : null}
        </AdminTableActions>
      ),
    },
  ];

  return (
    <>
    <div className="w-full h-full flex flex-col">
      <div className="flex-1 flex flex-col min-h-0">
        {/* 头部操作栏 - 响应式 */}
        <AdminPageHeader
          title="合集管理"
          extra={
          <Space>
            {canEdit ? (
              <Button
                icon={<SortAscendingOutlined />}
                onClick={enterSortMode}
                loading={loadingSortList}
                size="small"
              >
                调整排序
              </Button>
            ) : null}
            {canCreate ? (
              <Button variant="solid" color="primary"
                icon={<PlusOutlined />}
                onClick={() => router.push('/c/collections/new')}
                size="small"
              >
                {isMobile ? '新建' : '创建合集'}
              </Button>
            ) : null}
          </Space>
          }
        />

        {/* 搜索 */}
        <div className="mb-4 shrink-0">
          <Search
            placeholder="搜索合集标题、Slug 或描述"
            allowClear
            enterButton={<SearchOutlined />}
            size="middle"
            value={searchInputValue}
            onSearch={(value) => updateQueryParams({ q: value, page: 1 })}
            onChange={(e) => setSearchInputValue(e.target.value)}
            onPressEnter={(e) => {
              e.preventDefault();
              updateQueryParams({ q: searchInputValue, page: 1 });
            }}
            style={isMobile ? { width: '100%' } : { maxWidth: 400 }}
          />
        </div>

        {/* 合集全局排序模式 */}
        {sortMode ? (
          <Card size="small" className="mb-4 shrink-0">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm text-gray-500">
                序号越大越靠前；用上下箭头调整顺序后保存。排序同时决定合集在 /collections 与首页书架中的顺序，以及推荐算法的第一合集。
              </span>
              <Space>
                <Button size="small" onClick={() => { setSortMode(false); setSortDirty(false); }}>
                  取消
                </Button>
                <Button
                  size="small"
                  color="primary"
                  variant="solid"
                  icon={<SaveOutlined />}
                  onClick={handleSaveSort}
                  disabled={!sortDirty || sortList.length === 0}
                  loading={savingSort}
                >
                  保存排序
                </Button>
              </Space>
            </div>
            <div className="space-y-2">
              {sortList.map((collection, index) => (
                <div key={collection.id} className="flex items-center gap-3 rounded border px-3 py-2">
                  <span className="w-8 text-center text-lg font-bold text-gray-400">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{collection.title}</span>
                  <Tag color="purple">排序 {sortList.length - index}</Tag>
                  <Space>
                    <Button
                      size="small"
                      icon={<ArrowUpOutlined />}
                      disabled={index === 0}
                      onClick={() => handleSortMove(index, -1)}
                    />
                    <Button
                      size="small"
                      icon={<ArrowDownOutlined />}
                      disabled={index === sortList.length - 1}
                      onClick={() => handleSortMove(index, 1)}
                    />
                  </Space>
                </div>
              ))}
            </div>
            {sortDirty ? (
              <div className="mt-3 text-sm text-amber-600">排序尚未保存</div>
            ) : null}
          </Card>
        ) : null}

        {/* 响应式表格/卡片 */}
        <ResponsiveTable
          columns={columns}
          dataSource={collections}
          rowKey="id"
          loading={loading}
          renderMobileCard={renderMobileCard}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            total: pagination.total,
            showTotal: (total) => `共 ${total} 个合集`,
            showSizeChanger: true,
            showQuickJumper: true,
            pageSizeOptions: ['10', '20', '50', '100'],
          }}
          onChange={(paginationConfig) => {
            updateQueryParams({
              page: paginationConfig.current || 1,
              pageSize: paginationConfig.pageSize || 20,
            });
          }}
        />
      </div>
    </div>

    {/* 变更历史弹窗 */}
    <EntityChangeHistoryModal
      visible={changeHistoryModal.visible}
      onClose={() =>
        setChangeHistoryModal({
          visible: false,
          collectionId: null,
          collectionName: null,
        })
      }
      entityType={EntityType.COLLECTION}
      entityId={changeHistoryModal.collectionId || 0}
      entityName={changeHistoryModal.collectionName || undefined}
    />
    </>
  );
}

/**
 * 默认导出组件，使用 Suspense 包裹以支持 useSearchParams
 */
export default function CollectionsManagePage() {
  return (
    <Suspense fallback={
      <div className="flex h-screen items-center justify-center">
        <div>加载中...</div>
      </div>
    }>
      <CollectionsManagePageContent />
    </Suspense>
  );
}
