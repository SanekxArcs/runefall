import type { Dict } from './index';
import { plSaga } from './pl-saga';
import { uk } from './uk';

export const pl: Dict = { ...uk, ...plSaga };
