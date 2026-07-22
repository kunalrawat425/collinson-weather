import { Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { GqlExceptionFilter } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';
import { ThirdPartyServiceError } from './errors';

@Catch()
export class GlobalExceptionFilter implements GqlExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown) {

    if (exception instanceof ThirdPartyServiceError) {
      const body = exception.getResponse() as Record<string, unknown>;
      this.logger.error(
        `[third_party_failure] service="${body.service}" status=${exception.getStatus()} message="${body.message}"`,
        exception.stack,
      );
      throw new GraphQLError(String(body.message), {
        extensions: { code: 'THIRD_PARTY_ERROR', status: exception.getStatus(), service: body.service },
      });
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'object' && response !== null
          ? ((response as Record<string, unknown>).message ?? exception.message)
          : exception.message;
      const msg = Array.isArray(message) ? message.join(', ') : String(message);

      if (status >= 500) {
        this.logger.error(`[http_exception] status=${status} message="${msg}"`, exception.stack);
      } else {
        this.logger.warn(`[http_exception] status=${status} message="${msg}"`);
      }

      throw new GraphQLError(msg, {
        extensions: { code: this.statusToCode(status), status },
      });
    }

    // Completely unhandled — log full stack
    const msg = exception instanceof Error ? exception.message : String(exception);
    this.logger.error(
      `[unhandled_exception] ${msg}`,
      exception instanceof Error ? exception.stack : undefined,
    );
    throw new GraphQLError('Internal server error', {
      extensions: { code: 'INTERNAL_SERVER_ERROR', status: 500 },
    });
  }

  private statusToCode(status: number): string {
    const map: Record<number, string> = {
      [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
      [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
      [HttpStatus.UNAUTHORIZED]: 'UNAUTHORIZED',
      [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
      [HttpStatus.BAD_GATEWAY]: 'BAD_GATEWAY',
      [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
    };
    return map[status] ?? 'HTTP_ERROR';
  }
}
