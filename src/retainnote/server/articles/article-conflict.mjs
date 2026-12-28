import { t } from '@blog/i18n/index.mjs';

export class ArticleConflictError extends Error {
	constructor(message) {
		super(message);
		this.name = 'ArticleConflictError';
		this.statusCode = 409;
	}
}

export class ArticleNotFoundError extends Error {
	constructor(message = t('页面不存在')) {
		super(message);
		this.name = 'ArticleNotFoundError';
		this.statusCode = 404;
	}
}
