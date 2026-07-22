import { Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { GqlExceptionFilter, GqlArgumentsHost } from '@nestjs/graphql';
import { GraphQLError } from 'graphql';

@Catch()
export class GlobalExceptionFilter implements GqlExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown) {
    const host = GqlArgumentsHost.create({} as any);
    void host;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const message =
        typeof exception.getResponse() === 'object'
          ? (exception.getResponse() as any).message ?? exception.message
          : exception.message;

      this.logger.warn(`HttpException [${status}]: ${message}`);

      throw new GraphQLError(Array.isArray(message) ? message.join(', ') : message, {
        extensions: { code: this.statusToCode(status), status },
      });
    }

    this.logger.error('Unhandled exception', exception instanceof Error ? exception.stack : String(exception));
    throw new GraphQLError('Internal server error', {
      extensions: { code: 'INTERNAL_SERVER_ERROR', status: 500 },
    });
  }

  private statusToCode(status: number): string {
    if (status === HttpStatus.NOT_FOUND) return 'NOT_FOUND';
    if (status === HttpStatus.BAD_REQUEST) return 'BAD_REQUEST';
    if (status === HttpStatus.UNAUTHORIZED) return 'UNAUTHORIZED';
    return 'HTTP_ERROR';
  }
}
