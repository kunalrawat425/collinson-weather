import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import { Observable, throwError } from 'rxjs';
import { tap, catchError } from 'rxjs/operators';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('GraphQL');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const gqlCtx = GqlExecutionContext.create(context);
    const info = gqlCtx.getInfo<{ fieldName: string }>();
    const args = gqlCtx.getArgs<Record<string, unknown>>();
    const operationName = info?.fieldName ?? 'unknown';
    const start = Date.now();

    this.logger.log(`→ ${operationName} args=${JSON.stringify(args)}`);

    return next.handle().pipe(
      tap(() => {
        this.logger.log(
          `← ${operationName} completed in ${Date.now() - start}ms`,
        );
      }),
      catchError((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `✗ ${operationName} failed after ${Date.now() - start}ms — ${msg}`,
          err instanceof Error ? err.stack : undefined,
        );
        return throwError(() => err);
      }),
    );
  }
}
