import { hotView } from '../../updates/views';
import { AnswerBody as BuiltInAnswerBody } from './ServerAnswer';
import * as AnswerBodyHost from './ServerAnswer.host';

/** Shared by folded and unfolded answers. */
export const AnswerBody = hotView('ai-answer', 'AnswerBody', BuiltInAnswerBody, AnswerBodyHost);
