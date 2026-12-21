// Runs before each end-to-end test file, so every AppModule they build uses the test services.
import { useTestServices } from './test-env';

useTestServices();
