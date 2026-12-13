/** 文章写入的公开入口。协议层只处理认证、输入与响应。 */
export {
  createArticle, editArticle, deleteArticle, restoreArticle, rollbackArticle, EditArticleError,
} from './application';
