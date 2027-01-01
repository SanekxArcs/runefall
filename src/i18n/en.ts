import type { Dict } from './index';
import { enSaga } from './en-saga';
import { uk } from './uk';

export const en: Dict = { ...uk, ...enSaga };
