import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { GqlContextType, GqlExceptionFilter } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';
import { Response } from 'express';
import { ThirdPartyServiceError } from './errors';

@Catch()
export class GlobalExceptionFilter implements GqlExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    // Only convert to GraphQLError when inside a GraphQL operation.
    // Plain HTTP requests (GET /, health checks) get a normal HTTP response.
    const isGql = host.getType<GqlContextType>() === 'graphql';

    if (!isGql) {
      const ctx = host.switchToHttp();
      const res = ctx.getResponse<Response>();
      const status =
        exception instanceof HttpException
          ? exception.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;
      const msg =
        exception instanceof HttpException
          ? exception.message
          : 'Internal server error';
      if (status >= 500) {
        this.logger.error(
          `[http] ${status} ${msg}`,
          exception instanceof Error ? exception.stack : String(exception),
        );
      }
      res.status(status).json({ statusCode: status, message: msg });
      return;
    }

    // --- GraphQL context below ---

    if (exception instanceof ThirdPartyServiceError) {
      const body = exception.getResponse() as Record<string, unknown>;
      const service = String(body.service);
      const message = String(body.message);
      this.logger.error(
        `[third_party_failure] service="${service}" status=${exception.getStatus()} message="${message}"`,
        exception.stack,
      );
      throw new GraphQLError(message, {
        extensions: {
          code: 'THIRD_PARTY_ERROR',
          status: exception.getStatus(),
          service: body.service,
        },
      });
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const rawMessage =
        typeof response === 'object' && response !== null
          ? ((response as Record<string, unknown>).message ?? exception.message)
          : exception.message;
      const msg = Array.isArray(rawMessage)
        ? (rawMessage as unknown[]).map((v) => String(v)).join(', ')
        : typeof rawMessage === 'string'
          ? rawMessage
          : exception.message;

      if (status >= 500) {
        this.logger.error(
          `[http_exception] status=${status} message="${msg}"`,
          exception.stack,
        );
      } else {
        this.logger.warn(`[http_exception] status=${status} message="${msg}"`);
      }

      throw new GraphQLError(msg, {
        extensions: { code: this.statusToCode(status), status },
      });
    }

    const msg =
      exception instanceof Error ? exception.message : String(exception);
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
